import { and, desc, eq, inArray, or } from "drizzle-orm";
import {
  internalCredentials,
  users,
  userIssueMentions,
  userIssueReplies,
  userIssues,
} from "../drizzle/schema";
import { createAuditLog, getDb } from "./db";
import { storagePut } from "./storage";

const INTERNAL_ROLES = ["staff", "leader", "admin"] as const;

type AttachmentInput = {
  name: string;
  contentType: string;
  dataUrl: string;
};

function isLeaderRole(role: string) {
  return role === "leader" || role === "admin";
}

function parseDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:([a-zA-Z0-9.+-]+);base64,([a-zA-Z0-9+/=]+)$/);
  if (!match) throw new Error("Attachment must be a base64 data URL");
  const [, contentType, encoded] = match;
  if (!contentType.startsWith("image/") && contentType !== "application/pdf" && contentType !== "text/plain") {
    throw new Error("Only images, PDF and text attachments are supported");
  }
  if (encoded.length > 12_000_000) throw new Error("Image is too large; maximum supported size is 9 MB");
  return { contentType, buffer: Buffer.from(encoded, "base64") };
}

async function uploadAttachment(path: string, attachment?: AttachmentInput) {
  if (!attachment) return null;
  const { contentType, buffer } = parseDataUrl(attachment.dataUrl);
  const uploaded = await storagePut(path, buffer, contentType);
  return { name: attachment.name.slice(0, 255), type: contentType, url: uploaded.url };
}

export async function listUserDirectory() {
  const database = await getDb();
  if (!database) return [];
  const rows = await database
    .select({ user: users, credential: internalCredentials })
    .from(users)
    .innerJoin(internalCredentials, eq(internalCredentials.userId, users.id))
    .where(inArray(users.role, INTERNAL_ROLES))
    .orderBy(users.name);
  return rows.map(row => ({
    id: row.user.id,
    username: row.credential.username,
    displayName: row.user.name ?? row.credential.username,
    profilePhotoUrl: row.user.profilePhotoUrl,
    role: row.user.role === "admin" ? "leader" : row.user.role,
    active: Boolean(row.credential.active),
  }));
}

export async function getUserProfile(userId: number) {
  const directory = await listUserDirectory();
  return directory.find(user => user.id === userId) ?? null;
}

export async function updateUserProfile(input: {
  actorUserId: number;
  targetUserId: number;
  displayName?: string;
  email?: string | null;
}) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const actor = await database.select({ role: users.role }).from(users).where(eq(users.id, input.actorUserId)).limit(1);
  if (!actor[0]) throw new Error("User not found");
  if (input.actorUserId !== input.targetUserId && !isLeaderRole(actor[0].role)) throw new Error("Only a Leader can update another user profile");

  await database.update(users).set({
    name: input.displayName?.trim() || undefined,
    email: input.email?.trim() || null,
  }).where(eq(users.id, input.targetUserId));
  await createAuditLog({
    actorUserId: input.actorUserId,
    action: "user.profile_update",
    entityType: "user",
    entityId: String(input.targetUserId),
    outcome: "success",
    details: JSON.stringify({ fields: ["displayName", "email"] }),
  });
  return getUserProfile(input.targetUserId);
}

export async function updateProfilePhoto(input: { actorUserId: number; targetUserId: number; dataUrl: string }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const actor = await database.select({ role: users.role }).from(users).where(eq(users.id, input.actorUserId)).limit(1);
  if (!actor[0]) throw new Error("User not found");
  if (input.actorUserId !== input.targetUserId && !isLeaderRole(actor[0].role)) throw new Error("Only a Leader can update another user profile");
  const { contentType, buffer } = parseDataUrl(input.dataUrl);
  if (!contentType.startsWith("image/")) throw new Error("Profile photo must be an image");
  const uploaded = await storagePut(`users/${input.targetUserId}/profile`, buffer, contentType);
  await database.update(users).set({ profilePhotoUrl: uploaded.url }).where(eq(users.id, input.targetUserId));
  await createAuditLog({
    actorUserId: input.actorUserId,
    action: "user.profile_photo_update",
    entityType: "user",
    entityId: String(input.targetUserId),
    outcome: "success",
    details: JSON.stringify({ contentType }),
  });
  return getUserProfile(input.targetUserId);
}

export async function listUserIssues(input: { userId: number; role: string }) {
  const database = await getDb();
  if (!database) return [];
  const visibility = isLeaderRole(input.role)
    ? undefined
    : or(eq(userIssues.createdBy, input.userId), eq(userIssues.assignedTo, input.userId));
  const rows = await database
    .select({
      issue: userIssues,
      creator: users,
    })
    .from(userIssues)
    .innerJoin(users, eq(users.id, userIssues.createdBy))
    .where(visibility)
    .orderBy(desc(userIssues.updatedAt));
  if (rows.length === 0) return [];

  const issueIds = rows.map(row => row.issue.id);
  const assigneeIds = [...new Set(rows.map(row => row.issue.assignedTo))];
  const assigneeUsers = await database.select().from(users).where(inArray(users.id, assigneeIds));
  const assigneeMap = new Map(assigneeUsers.map(user => [user.id, user]));
  const mentions = await database.select().from(userIssueMentions).where(inArray(userIssueMentions.issueId, issueIds));
  const replies = await database
    .select({ reply: userIssueReplies, author: users })
    .from(userIssueReplies)
    .innerJoin(users, eq(users.id, userIssueReplies.authorId))
    .where(inArray(userIssueReplies.issueId, issueIds))
    .orderBy(userIssueReplies.createdAt);
  const mentionIds = [...new Set(mentions.map(mention => mention.userId))];
  const mentionUsers = mentionIds.length ? await database.select().from(users).where(inArray(users.id, mentionIds)) : [];
  const mentionMap = new Map(mentionUsers.map(user => [user.id, user]));

  return rows.map(row => ({
    ...row.issue,
    creator: { id: row.creator.id, name: row.creator.name },
    assignee: (() => {
      const user = assigneeMap.get(row.issue.assignedTo);
      return { id: row.issue.assignedTo, name: user?.name ?? "Unknown user", email: user?.email };
    })(),
    mentions: mentions.filter(mention => mention.issueId === row.issue.id).map(mention => {
      const user = mentionMap.get(mention.userId);
      return { id: mention.userId, name: user?.name ?? "Unknown user" };
    }),
    replies: replies.filter(reply => reply.reply.issueId === row.issue.id).map(reply => ({
      ...reply.reply,
      author: { id: reply.author.id, name: reply.author.name },
    })),
  }));
}

async function assertInternalUser(database: any, userId: number) {
  const rows = await database.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  if (!rows[0] || !INTERNAL_ROLES.includes(rows[0].role)) throw new Error("Internal user not found");
}

export async function createUserIssue(input: {
  createdBy: number;
  assignedTo: number;
  subject: string;
  description: string;
  priority: "low" | "normal" | "high" | "urgent";
  mentionUserIds: number[];
  attachment?: AttachmentInput;
}) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  await assertInternalUser(database, input.createdBy);
  await assertInternalUser(database, input.assignedTo);
  const mentionIds = [...new Set(input.mentionUserIds)].filter(id => id !== input.createdBy);
  for (const userId of mentionIds) await assertInternalUser(database, userId);
  const attachment = await uploadAttachment(`user-issues/${input.createdBy}`, input.attachment);
  const [result] = await database.insert(userIssues).values({
    createdBy: input.createdBy,
    assignedTo: input.assignedTo,
    subject: input.subject.trim(),
    description: input.description.trim(),
    priority: input.priority,
    status: "sent",
    attachmentName: attachment?.name,
    attachmentUrl: attachment?.url,
    attachmentType: attachment?.type,
  });
  const issueId = Number(result.insertId);
  if (mentionIds.length) await database.insert(userIssueMentions).values(mentionIds.map(userId => ({ issueId, userId })));
  await createAuditLog({
    actorUserId: input.createdBy,
    action: "user_issue.create",
    entityType: "user_issue",
    entityId: String(issueId),
    outcome: "success",
    details: JSON.stringify({ assignedTo: input.assignedTo, priority: input.priority, mentionCount: mentionIds.length, hasAttachment: Boolean(attachment) }),
  });
  return { issueId } as const;
}

export async function replyToUserIssue(input: { issueId: number; authorId: number; body: string; attachment?: AttachmentInput }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  const issueRows = await database.select().from(userIssues).where(eq(userIssues.id, input.issueId)).limit(1);
  if (!issueRows[0]) throw new Error("Issue not found");
  await assertInternalUser(database, input.authorId);
  const actor = await database.select({ role: users.role }).from(users).where(eq(users.id, input.authorId)).limit(1);
  if (!actor[0] || (!isLeaderRole(actor[0].role) && issueRows[0].createdBy !== input.authorId && issueRows[0].assignedTo !== input.authorId)) throw new Error("You cannot reply to this issue");
  const attachment = await uploadAttachment(`user-issues/${input.issueId}`, input.attachment);
  await database.insert(userIssueReplies).values({
    issueId: input.issueId,
    authorId: input.authorId,
    body: input.body.trim(),
    attachmentName: attachment?.name,
    attachmentUrl: attachment?.url,
    attachmentType: attachment?.type,
  });
  await database.update(userIssues).set({ status: "replied" }).where(eq(userIssues.id, input.issueId));
  await createAuditLog({ actorUserId: input.authorId, action: "user_issue.reply", entityType: "user_issue", entityId: String(input.issueId), outcome: "success", details: null });
  return { success: true } as const;
}

export async function markUserIssueRead(input: { issueId: number; userId: number }) {
  const database = await getDb();
  if (!database) throw new Error("Database is not available");
  await database.update(userIssues).set({ status: "read" }).where(and(eq(userIssues.id, input.issueId), eq(userIssues.assignedTo, input.userId), eq(userIssues.status, "sent")));
  return { success: true } as const;
}
