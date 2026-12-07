# Velo Internal Operations TODO

## 1. Internal accounts and permissions
- The internal system is English-only and uses internal Username/Password accounts.
- The system supports `Leader` and `Staff` roles.
- Each internal Leader and Staff user has separate login Username and visible Display Name fields plus a Profile Photo. Email remains an internal backend field and is not shown or requested in the normal user screens. User Label is not part of the account UI.
- Leader can update product data, stock quantities, locations, system settings, create users, reset passwords, create GL, perform stock adjustment, and review activity history.
- Staff can perform Receiving, Put Away, Picking GL, Sorting, Short Delivery, close orders, and resolve operational System Issues. Staff cannot update locations/settings or create users.
- Leader password reset uses a new temporary password and never exposes or stores the old password.

## 1A. Control Center profiles and internal mail
- Control Center contains `Create New User` for Leader, `Send Email`, `System Settings`, `Connect Printer`, and Logout. My Profile opens from the user name/profile control at the top right.
- Leader and Staff can maintain their profile photo and visible Display Name; Role is shown, while passwords, Email Address, and User Label are not shown in the normal UI.
- `Send Email` addresses another internal user by visible name and supports Subject, Message, Priority (`Low`, `Normal`, `High`, `Urgent`), multiple `Mention` users, optional attachment, and Reply history.
- Messages are stored inside VOS with sender, recipient, mentions, timestamps, status, and replies. External Gmail/Outlook/SMTP delivery is not claimed until a provider is configured.

## 2. Responsive application
- The system is a Responsive Web App usable on Windows, Mac, iPhone, Android, laptop, and desktop.
- The interface uses a white background until the user supplies the Velo logo background asset.
- The first screen after login is clean and empty except for the VOS identity; Search is in the upper-right header. Operational controls are accessed through Control Center and the left navigation.

## 3. Search and Inquiry
- Search accepts the operational query only; Picking GL, reports, Receiving, Create New User, Send Email, System Settings, Connect Printer, and password actions are exposed through the navigation and Control Center according to role.
- Inquiry accepts Order Number, Item Code, and Stock Location.
- Item Code enquiry shows related orders, quantities, locations, Missing, and Damage information.
- Stock Location enquiry shows the exact items and quantities stored in that location.
- Closed orders do not appear in normal Search results, but can be opened through Inquiry or Report Close Order.
- A closed order can be reopened for viewing and label reprint; reprint is available to an authenticated internal user who can open the order.

## 4. Receiving Session
- Staff can create a `New Receiving` session for a supplier invoice/shipment.
- A Receiving Session stores the invoice or shipment reference number, Supplier, Receiving Date, and editable Reference.
- Each received Item Code/Barcode is scanned and assigned a received quantity.
- The Receiving Report supports `Short Received`, `Damage on Receiving`, `Wrong Item`, `System Issue`, and `Missing from Shipment`.
- Receiving increases `Received Quantity`.
- Staff can execute Put Away after receiving; Put Away moves the quantity into a Stock Location and makes it part of `Available Quantity`.
- Receiving History records sessions, items, quantities, statuses, users, timestamps, and references.
- Leader and Staff can update the saved Supplier, Invoice/Shipment Reference, Receiving Date, and Reference after a session is created.
- Each received product can have a PNG/JPG/WEBP image up to 1 MB; the image is shown during Receiving, Put Away, and Picking and can be replaced later.

## 5. Inventory and locations
- Inventory records Item Code, Product Name, Product Specifications, Stock Location, Available Quantity, Received Quantity, and Current State.
- Stock Locations are separate from Order Locations. Stock locations start with `A`; Order/Sorting locations start with `ON`.
- Stock Location Report shows the exact contents and quantities of each location.
- Staff can execute normal Receiving and Put Away operations.
- Leader-only Stock Adjustment corrects counted differences, damage, lost stock, extra stock, or data correction and requires a reason. Adjustments never delete the previous movement.
- Stock Transfer between locations and stock movement history are included.

## 6. GL, picking, sorting and order close
- Orders from the Velo store arrive automatically in the internal system.
- `Create GL` creates a sequential private GL such as `GL0000001`.
- `Orders per GL` defaults to `1` for the early operating phase instead of requiring 50 orders.
- Leader can change and automatically save the positive `Orders per GL` value; Staff uses the saved value and cannot change it.
- Each new GL takes the oldest ready orders up to the saved capacity, stores that capacity on the GL batch, and leaves remaining ready orders for the next GL. Existing GL batches are not changed.
- A GL calculates total units and assigns one `ON` Order Location per included order.
- Stages are `Create GL`, `Picking GL`, `Sorting`, and `Close Order`.
- Picking scans the Stock Location and Item Code.
- Sorting scans the ON Order Location and Item Code to split pieces by Order.
- The system blocks an invalid stock-location extraction and shows `Not picking location` when the movement is not allowed.
- A complete order shows `Done` with a check mark inside the system. A short order can close as `Missing` and appears in the issue reports.

## 7. Labels and close reports
- Each closed Done Order can print its own thermal label; GL labels are not printed as a batch.
- The label contains customer name, phone, full address, Order Number, barcode, payment method, and `Velo Shipping`.
- Paper size is selected at print time, including A6, 10×15 cm, 4×6 in, and other configured sizes.
- Reprint is available by opening the closed Order and choosing `View All SKUs` or `New Print`.
- `Report Close Order` exports Done closed orders to a new Excel file.

## 8. Reports
- `Report Order` and `Report Issue` cover `Missing`, `Damage`, `Short Delivery`, and `System Issue`. There is no Physical Issue and no separate Exception Queue.
- `Report Stock` creates a new Excel workbook containing the full stock with Item Code, Product Name, Product Specifications, Stock Location, Available Quantity, Received Quantity, and Current State. Product images are not included.
- `Report Location` can display and export exact location contents.
- `Receiving Report` and `Receiving History` include the user and time so receiving problems can be traced.
- `User Activity History` records sensitive operational actions, including Receiving, Put Away, Stock Adjustment, close, and reprint.

## 9. Updates and maintenance
- Leader can update product names/specifications, quantities, users, and system settings from the internal Update area.
- The system exposes System Version and Check for Update.
- Updates must come from an approved Velo source; arbitrary code from an unknown link is not executed.
- A required update can block operational work until the approved version is installed.

## 10. Customer CRM
- Search contains a `Customer CRM` option available to Leader users only.
- Customer CRM searches by Order Number or Shipment Order and displays Customer Name, Customer Phone, Full Address, Order Number/Shipment Order, Order Status, Total Amount, and the `Order Accepted` state.
- Customer CRM is read-only for customer/order fields and also stores a Leader-visible complaint record linked to the Order Number, customer name and phone, optional SQ/Item Code, problem description, status, timestamp, and optional complaint photo.
- Customer data is hidden from normal operational screens and is available through Customer CRM, the customer Label, and Report Order.
- SMS is not sent by Velo at this stage. A future E-commerce Store integration will pass service events to the messaging flow in Arabic.
- The future message log stores time, status, message text, sender/user, attempt number, and failure reason.
- The first future send is normal; a second send requires Leader approval. Real SMS is not enabled now.

## 11. Work Order classification
- The former `Overview` navigation label is `Work Order`.
- Every Order stores an `orderType` of `B2C` (`Business to Customer`) or `B2B` (`Business to Business`), with `B2C` as the default.
- Existing Orders are treated as `B2C` by the database default.
- Work Order provides a filter for `All Work Orders`, `B2B`, and `B2C`.
- The filtered Work Order view displays order count, total pieces, ready orders, missing orders, order number, type, status, pieces, city, and created date.
