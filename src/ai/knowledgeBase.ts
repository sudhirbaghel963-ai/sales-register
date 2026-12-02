/**
 * Grounded Knowledge Base for Apex AI Assistant (Sales Register & Digital Ledger PWA).
 * Every chunk reflects verified features, workflows, schemas, RPCs, and rules in this app.
 */

export interface KnowledgeDocumentChunk {
  docKey: string;
  title: string;
  category:
    | 'overview'
    | 'pos_billing'
    | 'customers'
    | 'products'
    | 'udhaar_khata'
    | 'collections'
    | 'sales_register'
    | 'receipt_sharing'
    | 'analytics_reports'
    | 'settings_users'
    | 'security_rls'
    | 'pwa_offline'
    | 'troubleshooting';
  content: string;
  metadata: {
    module: string;
    keywords: string[];
    roles: ('admin' | 'partner')[];
  };
}

export const SALES_REGISTER_KNOWLEDGE_BASE: KnowledgeDocumentChunk[] = [
  {
    docKey: 'overview-navigation-01',
    title: 'Application Modules, Navigation & Keyboard Shortcuts',
    category: 'overview',
    content:
      'Sales Register & Digital Ledger PWA has two staff roles: Admin and Partner. The main navigation sidebar (desktop) and mobile bottom bar include: Overview (Dashboard KPIs and recent bills), POS Billing (shortcut F2, or the centered + button on mobile bottom bar), Sales Register (search, view, edit, cancel, print, share bills), Customers (full customer directory and profiles), Credit Ledger (credit accounts ledger and outstanding balances), Debt Collections (collection history, reversals, and refunds), Products (item catalog with default units and optional barcodes), Analytics, Reports & Export (Excel .xlsx reports), Store Settings, and User Directory (Admin-only).',
    metadata: {
      module: 'AppShell',
      keywords: ['navigation', 'sidebar', 'bottom nav', 'F2', 'shortcut', 'modules', 'overview'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'pos-billing-workflow-01',
    title: 'Creating a Multi-Product Bill in POS Billing',
    category: 'pos_billing',
    content:
      'To create a bill, open POS Billing (press F2 on desktop or tap the centered + button on mobile). Bill date defaults to today in Asia/Kolkata (IST) timezone and future-dated bills are strictly disallowed by the database. Add one or more product rows using "+ Add Product". Each line item requires Product Description, Unit (Piece, Meter, Box, Roll, Kg, Coil, Set, Packet, Pair), Quantity (> 0), and Unit Price (> 0). On mobile, each product row stacks vertically so all fields are visible without horizontal scrolling. Line totals and Grand Total compute automatically. Choose a Payment Mode: Cash, UPI, Card, Cheque, Bank Transfer, or Credit (On Account), then click Generate Bill.',
    metadata: {
      module: 'NewBillPOS',
      keywords: ['new bill', 'pos', 'add product', 'units', 'quantity', 'price', 'generate bill', 'IST'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'pos-billing-payments-02',
    title: 'Payment Modes & Credit (On Account) Bill Rules',
    category: 'pos_billing',
    content:
      'Supported payment modes in Sales Register are: cash, upi, card, cheque, bank_transfer, and credit (stored internally as udhaar). Immediate payment modes (cash, upi, card, cheque, bank_transfer) can be billed either to a Walk-in Customer or to a saved customer. However, selecting Credit (On Account) strictly requires linking a saved customer profile—creating a credit bill without a customer is rejected by rpc_create_bill. When a credit bill is generated, the system atomically inserts the bill, bill items, and a corresponding debit_sale entry in customer_ledger, increasing that customer’s outstanding balance.',
    metadata: {
      module: 'NewBillPOS',
      keywords: ['payment mode', 'cash', 'upi', 'card', 'cheque', 'bank transfer', 'credit', 'udhaar', 'walk-in'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'customers-autocomplete-01',
    title: 'Customer Autocomplete, Smart Suggestions & Walk-In Bills',
    category: 'customers',
    content:
      'In POS Billing, typing at least 1–2 characters in the customer input opens smart autocomplete suggestions (case-insensitive partial matching, prioritizing names that start with your query). Each suggestion displays the customer name, mobile number (if saved), and current outstanding balance. Selecting a saved customer links the bill to their customer ID and auto-fills their saved mobile number into the optional WhatsApp field. For immediate Cash/UPI/Card walk-in sales, you do not need to save a customer record; leave customer blank for a Walk-in Customer bill, or create/save a new customer only when needed.',
    metadata: {
      module: 'NewBillPOS / Customers',
      keywords: ['customer autocomplete', 'suggestions', 'whatsapp number', 'walk-in', 'duplicate customer'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'customers-vs-khata-02',
    title: 'Difference Between Customers Directory and Credit Ledger',
    category: 'customers',
    content:
      'Customers Directory and Credit Ledger serve distinct workflows. The Customers screen is the complete customer master directory showing all saved customers (name, phone, address, active status, total purchases, bill count, and profile history), including cash/UPI customers who never used credit. Credit Ledger focuses strictly on credit accounts—customers with credit sales, payment collections, refunds, or outstanding credit balances—showing total receivables, itemized customer_ledger statement, and direct actions to Collect Payment, Issue Refund, or Reverse an erroneous collection.',
    metadata: {
      module: 'CustomersDirectory / CreditLedger',
      keywords: ['customers directory', 'credit ledger', 'difference', 'profile', 'receivables'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'products-library-01',
    title: 'Product Catalog, Units & Automatic Product Saving',
    category: 'products',
    content:
      'The Products screen manages your reusable product catalog (name, default_unit, optional barcode, and active status). Supported standard units are Piece, Meter, Box, Roll, Kg, Coil, Set, Packet, and Pair. Product names are protected against duplicates by a case-insensitive trimmed unique database index (idx_products_lower_trimmed_name). Whenever a bill is created through rpc_create_bill, any newly typed product names that are not yet in the catalog are automatically saved into the products library along with their chosen unit so they appear in future POS autocomplete.',
    metadata: {
      module: 'ProductsScreen',
      keywords: ['products', 'autocomplete', 'auto-save', 'unit', 'barcode', 'duplicate'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'udhaar-collections-01',
    title: 'Recording Debt Collections, Reversals & Refunds',
    category: 'collections',
    content:
      'To record money received against a customer’s outstanding balance, use Collect Payment in Credit Ledger or Debt Collections. This calls rpc_record_collection, creating an immutable credit_payment ledger entry with payment mode (cash, upi, card, cheque, bank_transfer), IST date, and optional notes. If a collection was entered by mistake, never delete ledger rows—use Reverse Collection (rpc_reverse_collection) with a mandatory reason, which posts a linked debit_reversal entry and preserves the audit log. Refunds to customers use rpc_record_refund (debit_refund). Customer outstanding balance is calculated dynamically in the customer_balances view from debits minus credits.',
    metadata: {
      module: 'CreditLedger / Collections',
      keywords: ['collect payment', 'collection', 'reverse collection', 'refund', 'customer_ledger', 'balance'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'sales-register-edit-cancel-01',
    title: 'Sales Register: Viewing, Editing & Cancelling Bills with Audit Trail',
    category: 'sales_register',
    content:
      'Sales Register lists historical bills with filters for date, search, payment mode, and status (completed or cancelled). Staff can open any bill to view items, print an 80mm receipt, share the PDF, Edit Bill, or Cancel Bill. Editing a completed bill (rpc_edit_bill) requires an edit reason and atomically updates bill metadata, line items, and linked credit ledger entries if applicable. Cancelling a bill (rpc_cancel_bill) requires a cancellation reason, marks status as cancelled (bills are never hard-deleted), posts a credit_reversal ledger entry if the bill was sold on credit, and records full before/after JSON snapshots in bill_audit_logs.',
    metadata: {
      module: 'SalesRegister',
      keywords: ['edit bill', 'cancel bill', 'audit log', 'credit reversal', 'status', 'invoice'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'receipt-printing-80mm-01',
    title: '80mm Thermal Receipt Printing Setup',
    category: 'receipt_sharing',
    content:
      'Sales Register supports direct 80mm continuous thermal receipt printing via browser print styles (@media print) and ThermalReceipt. Each printed receipt includes the store name, address, phone, GSTIN (if configured in Store Settings), invoice number, IST date and time, customer name, itemized product descriptions, quantities, units, unit prices, item totals, grand total, payment mode, and custom receipt footer message.',
    metadata: {
      module: 'ThermalReceipt',
      keywords: ['print', 'thermal printer', '80mm', 'receipt', 'GSTIN', 'footer'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'whatsapp-pdf-sharing-01',
    title: 'Sharing Bill PDF as a WhatsApp Document Attachment',
    category: 'receipt_sharing',
    content:
      'WhatsApp Bill Sharing sends the actual generated PDF receipt—not just a text link. Using jsPDF, the app generates an 80mm receipt file named Bill_[BillNumber].pdf containing all bill items, prices, totals, payment mode, and shop details. On mobile devices (especially Android PWA) that support Web Share API file sharing (navigator.canShare({ files }) and navigator.share({ files })), the native Android share sheet opens so you select WhatsApp and the customer contact, attaching the PDF as a document ready to review and send. On desktop or unsupported browsers, the app downloads Bill_[BillNumber].pdf and guides you to attach it manually in WhatsApp Web/Desktop. The app never claims a bill was sent automatically—the user confirms sending inside WhatsApp.',
    metadata: {
      module: 'billShareUtils',
      keywords: ['whatsapp', 'pdf', 'share', 'web share api', 'attachment', 'Bill_', 'mobile'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'analytics-reports-excel-01',
    title: 'Analytics Presets & Secure Excel (.xlsx) Export',
    category: 'analytics_reports',
    content:
      'Analytics and Reports & Export compute business insights using Asia/Kolkata (IST) calendar presets: Today, Yesterday, Last 7 Days, Last 30 Days, This Month, Last Month, This Year, and Custom Date Range. Cancelled bills are excluded from completed sales revenue metrics. Reports & Export lets staff export Sales, Payment Mode Breakdown, Credit Ledger Balances, Debt Collections, and Product Sales to Excel (.xlsx). All string cells pass through formula-injection sanitization (prefixing leading =, +, -, @ characters) before spreadsheet generation.',
    metadata: {
      module: 'Analytics / Reports / excelExport',
      keywords: ['analytics', 'reports', 'excel', 'xlsx', 'export', 'presets', 'timezone'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'settings-users-roles-01',
    title: 'Store Settings, User Directory & Admin vs Partner Permissions',
    category: 'settings_users',
    content:
      'Store Settings lets you configure shop_name, phone, address, GSTIN, receipt_footer_message, and printer_paper_width (default 80mm). While both Admin and Partner users can view Store Settings and use all daily billing, customer, credit ledger, collection, product, analytics, and report features, ONLY Admin users can update Store Settings (enforced by database RLS is_admin()) or open User Directory. In User Directory, Admins can create new staff accounts (via admin-create-user Edge Function) or activate/deactivate accounts via rpc_admin_toggle_user_status. An admin cannot deactivate the sole remaining active admin.',
    metadata: {
      module: 'ShopSettings / UserManagement',
      keywords: ['store settings', 'admin', 'partner', 'roles', 'permissions', 'create user', 'deactivate'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'security-rls-architecture-01',
    title: 'Database Security, Supabase RLS & Financial Integrity Rules',
    category: 'security_rls',
    content:
      'Sales Register protects financial integrity at the PostgreSQL layer using Row-Level Security (RLS) and SECURITY DEFINER RPCs. Regular authenticated sessions have SELECT-only table privileges on bills, bill_items, customer_ledger, bill_audit_logs, and collection_audit_logs; direct SQL INSERT, UPDATE, or DELETE from the browser is blocked. Every financial write goes through validated transactional RPCs (rpc_create_bill, rpc_edit_bill, rpc_cancel_bill, rpc_record_collection, rpc_reverse_collection, rpc_record_refund). All AI Assistant queries are strictly read-only, executed under the logged-in user’s JWT context so RLS always applies, and Gemini API keys remain strictly server-side.',
    metadata: {
      module: 'Supabase Security',
      keywords: ['rls', 'security', 'rpc', 'read-only', 'api key', 'audit'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'pwa-offline-caching-01',
    title: 'PWA Installation, Offline Banner & Service Worker Caching Rules',
    category: 'pwa_offline',
    content:
      'Sales Register is an installable Progressive Web App (PWA) for Android, iOS, and Desktop with custom storefront icons and standalone display mode. The Service Worker (sw.js) caches only static shell files and immutable hashed JS/CSS bundles for fast startup. Authenticated Supabase REST, Auth, Realtime, Storage, Edge Function (/functions/), and non-GET requests completely bypass the Service Worker cache so financial numbers never become stale or leak across accounts. When internet connectivity drops, an Offline Warning Banner appears; generating bills or recording collections requires an active connection to Supabase.',
    metadata: {
      module: 'ServiceWorker / PWA',
      keywords: ['pwa', 'install', 'offline', 'service worker', 'cache', 'banner'],
      roles: ['admin', 'partner'],
    },
  },
  {
    docKey: 'troubleshooting-common-issues-01',
    title: 'Troubleshooting Common POS, Login, Credit & Sharing Errors',
    category: 'troubleshooting',
    content:
      'Common errors and fixes: (1) Credit sale requires a customer: select or create a saved customer before choosing Credit (On Account) payment mode. (2) "Future-dated bills are not allowed": set Bill Date to today or an earlier IST date. (3) Cannot save Store Settings: confirm your profile role is Admin (Partner accounts have read-only access to Store Settings). (4) Account blocked at login: ask an Admin to check User Directory and verify your account is Active. (5) WhatsApp PDF share downloads instead of opening share sheet: file sharing via Web Share API works on supported mobile browsers/Android PWA; desktop browsers download Bill_[BillNumber].pdf for manual WhatsApp attachment.',
    metadata: {
      module: 'Troubleshooting',
      keywords: ['error', 'fix', 'troubleshoot', 'future date', 'credit error', 'permission denied', 'desktop share'],
      roles: ['admin', 'partner'],
    },
  },
];
