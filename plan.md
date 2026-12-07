

## Inbound Logistics and maintenance additions

The internal system now includes an inbound logistics workflow. Staff creates a Receiving Session for a supplier invoice or shipment, stores the invoice/shipment reference, supplier, receiving date, and editable reference, then scans each Item Code/Barcode and records the received quantity. Staff performs Put Away into a Stock Location; the database separates Received Quantity from Available Quantity. Receiving Report and Receiving History preserve the user, timestamp, issue type, and reference so problems can be traced.

Leader-only Stock Adjustment corrects an inventory count, damage, lost stock, extra stock, or data correction with a mandatory reason and an immutable movement history. Stock Transfer, Location Report, and Stock Movement History support the logistics flow without deleting prior movements.

The first signed-in screen is a white, responsive and intentionally empty operational surface. Search is placed in the upper-right header and accepts Order Number, Item Code, or Stock Location; operational controls are exposed through navigation and Control Center. The system is English-only, works in desktop and mobile browsers, and can be packaged as an installable PWA later without changing the backend.

Internal accounts use Leader and Staff roles. Leader creates users and resets passwords with a new temporary password; the old password is never stored or displayed. Staff can receive, put away, pick, sort, close, and resolve operational issues. System Version and Check for Update use an approved Velo source and may block operations when a required update is pending; arbitrary remote code is never executed.


## Customer CRM addition

Customer CRM will be a Leader-only, read-only search surface inside the Velo Operations System. It will query existing order/customer records by Order Number or Shipment Order and reveal Customer Name, Customer Phone, Full Address, Order Number/Shipment Order, Order Status, Total Amount, and the Order Accepted state without exposing customer data in normal warehouse screens. It also stores Leader-visible complaint records tied to the order, customer phone, optional SQ/Item Code, problem description, status, timestamp, and optional photo. The screen will not send SMS in this phase. A future E-commerce Store service integration will provide Arabic messaging events; the database will be prepared for message time, status, text, sender, attempt number, and failure reason, with a Leader approval gate from the second send attempt. The design keeps the current Velo navy/gold operational interface.

## Configurable GL order capacity

Create GL keeps the existing sequential private GL numbering and all downstream Picking, Sorting, Close Order, and label behavior. The fixed capacity of 50 is replaced with a persisted `Orders per GL` setting whose default is 1 order for the early operating phase. A Leader can change the saved positive capacity when needed; the current saved value is shown in the Create GL control, and Staff-facing operational views use the saved value without being able to change it. Each new GL takes the oldest ready orders up to that capacity, stores the capacity on the batch for historical accuracy, and leaves any remaining ready orders for a later GL. The setting is stored in the managed database and changing it does not alter existing GL batches.

## Final Control Center and media design

The left Control Center exposes Create New User for Leader, Send Email, System Settings, Connect Printer, and Logout. My Profile opens from the top-right user control and shows the visible name, role, and profile photo; Email and User Label are not shown in the normal account UI. Send Email stores internal recipient-name threads with Subject, Message, Priority, Mention, attachment, and Reply history. External Gmail/Outlook/SMTP delivery remains a later integration.

System Settings retains the saved Orders per GL value, defaulting to one order, with automatic saving for Leader and read-only use for Staff. Connect Printer stores up to ten named thermal/A4 printers with paper size and a default selection; Test Print opens the browser print dialog with a barcode test page because browser security does not permit silent arbitrary Windows printer access.

Receiving sessions remain editable for Supplier, Invoice/Shipment Reference, Receiving Date, and Reference. Product images are uploaded through the trusted server to managed storage and indexed against Receiving and Inventory records. The same image is shown beside received products and in the selected Picking/Sorting order.

## Work Order classification

The former Overview navigation item is presented as Work Order. Each order stores a durable `orderType` enum with `b2c` as the default for existing and new orders, while `b2b` represents a direct business client and wholesale quantity flow. Work Order provides an All/B2B/B2C filter, then shows filtered order count, total pieces, ready and missing counts, and a compact operational table with order number, type, status, pieces, city, and created date. The filter is scoped to Work Order and does not change Picking, Sorting, or CRM behavior.
