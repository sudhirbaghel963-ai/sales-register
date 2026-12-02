import * as XLSX from 'xlsx';
import { formatPaymentModeUpper } from './paymentModeUtils';

/**
 * Sanitizes cell values to prevent CSV / Spreadsheet formula injection.
 * Prepends a single quote if string begins with =, +, -, @, \t, or \r.
 */
export function sanitizeCellValue(val: any): any {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^[=+\-@\t\r]/.test(trimmed)) {
      return `'${trimmed}`;
    }
    return trimmed;
  }
  return val;
}

export function formatCurrencyINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Export Sales Report to XLSX
 */
export function exportSalesReportToExcel(bills: any[], filename = 'Sales_Report.xlsx') {
  const headers = [
    'Bill Number',
    'Date',
    'Customer',
    'Payment Mode',
    'Items Count',
    'Total Amount (₹)',
    'Status',
    'Created By',
  ];

  const rows = bills.map((b) => [
    sanitizeCellValue(b.bill_number),
    sanitizeCellValue(b.bill_date),
    sanitizeCellValue(b.customer?.name || b.customer_name || 'Walk-in Customer'),
    sanitizeCellValue(formatPaymentModeUpper(b.payment_mode)),
    b.bill_items?.length || b.item_count || 1,
    Number(b.total_amount) || 0,
    sanitizeCellValue(b.status?.toUpperCase()),
    sanitizeCellValue(b.created_by_profile?.full_name || b.created_by_name || 'Staff'),
  ]);

  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  worksheet['!cols'] = [
    { wch: 18 },
    { wch: 14 },
    { wch: 24 },
    { wch: 16 },
    { wch: 12 },
    { wch: 18 },
    { wch: 14 },
    { wch: 20 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sales');
  XLSX.writeFile(workbook, filename);
}

/**
 * Export Credit Ledger Report to XLSX
 */
export function exportUdhaarReportToExcel(customers: any[], filename = 'Credit_Ledger_Report.xlsx') {
  const headers = [
    'Customer Name',
    'Phone',
    'Total Credit (₹)',
    'Total Collected (₹)',
    'Outstanding Balance (₹)',
    'Last Transaction Date',
  ];

  const rows = customers.map((c) => [
    sanitizeCellValue(c.name),
    sanitizeCellValue(c.phone || '—'),
    Number(c.total_udhaar) || 0,
    Number(c.total_received) || 0,
    Number(c.outstanding_balance) || 0,
    sanitizeCellValue(c.last_transaction_date || '—'),
  ]);

  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  worksheet['!cols'] = [
    { wch: 24 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 22 },
    { wch: 22 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Credit Ledger');
  XLSX.writeFile(workbook, filename);
}

/**
 * Export Collection Report to XLSX
 */
export function exportCollectionReportToExcel(collections: any[], filename = 'Collection_Report.xlsx') {
  const headers = [
    'Voucher Number',
    'Date',
    'Customer',
    'Amount (₹)',
    'Payment Mode',
    'Status',
    'Created By',
  ];

  const rows = collections.map((col) => {
    const isReversed = col.is_reversed || col.entry_type === 'debit_reversal';
    return [
      sanitizeCellValue(`REC-${col.id.slice(0, 8).toUpperCase()}`),
      sanitizeCellValue(col.entry_date || col.created_at?.slice(0, 10)),
      sanitizeCellValue(col.customer?.name || col.customer_name || 'Walk-in'),
      Number(col.amount) || 0,
      sanitizeCellValue(formatPaymentModeUpper(col.payment_mode)),
      isReversed ? 'REVERSED' : 'ACTIVE',
      sanitizeCellValue(col.recorded_by_profile?.full_name || 'Staff'),
    ];
  });

  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  worksheet['!cols'] = [
    { wch: 18 },
    { wch: 14 },
    { wch: 24 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 20 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Collections');
  XLSX.writeFile(workbook, filename);
}

/**
 * Export Product Sales Report to XLSX
 */
export function exportProductSalesReportToExcel(products: any[], filename = 'Product_Sales_Report.xlsx') {
  const headers = [
    'Product Name',
    'Unit',
    'Quantity Sold',
    'Bill Count',
    'Total Sales (₹)',
  ];

  const rows = products.map((p) => [
    sanitizeCellValue(p.product_name),
    sanitizeCellValue(p.unit),
    Number(p.quantity_sold) || 0,
    Number(p.bill_count) || 0,
    Number(p.total_sales) || 0,
  ]);

  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  worksheet['!cols'] = [
    { wch: 28 },
    { wch: 12 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Product Sales');
  XLSX.writeFile(workbook, filename);
}

/**
 * Export Complete Master Multi-Sheet Workbook
 * Contains all 5 required worksheets:
 * 1. Sales
 * 2. Summary
 * 3. Udhaar
 * 4. Collections
 * 5. Product Sales
 */
export function exportCompleteWorkbook(data: {
  bills: any[];
  summary: {
    period: string;
    totalCompletedSales: number;
    billCount: number;
    averageBillValue: number;
    paymentModeTotals: { mode: string; amount: number; count: number }[];
    grossCollections: number;
    reversedCollections: number;
    netCollections: number;
    outstandingUdhaar: number;
  };
  customers: any[];
  collections: any[];
  productSales: any[];
}, filename = 'Complete_Business_Report.xlsx') {
  const workbook = XLSX.utils.book_new();

  // --- Sheet 1: Sales ---
  const salesHeaders = [
    'Bill Number',
    'Date',
    'Customer',
    'Payment Mode',
    'Items Count',
    'Total Amount (₹)',
    'Status',
    'Created By',
  ];
  const salesRows = data.bills.map((b) => [
    sanitizeCellValue(b.bill_number),
    sanitizeCellValue(b.bill_date),
    sanitizeCellValue(b.customer?.name || b.customer_name || 'Walk-in Customer'),
    sanitizeCellValue(formatPaymentModeUpper(b.payment_mode)),
    b.bill_items?.length || b.item_count || 1,
    Number(b.total_amount) || 0,
    sanitizeCellValue(b.status?.toUpperCase()),
    sanitizeCellValue(b.created_by_profile?.full_name || b.created_by_name || 'Staff'),
  ]);
  const salesWs = XLSX.utils.aoa_to_sheet([salesHeaders, ...salesRows]);
  salesWs['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 24 }, { wch: 16 }, { wch: 12 }, { wch: 18 }, { wch: 14 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(workbook, salesWs, 'Sales');

  // --- Sheet 2: Summary ---
  const summaryAoa: any[][] = [
    ['Sales Register & Digital Ledger — Executive Summary'],
    ['Report Period', sanitizeCellValue(data.summary.period)],
    ['Generated At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
    [],
    ['Key Metric', 'Value'],
    ['Total Completed Sales (₹)', Number(data.summary.totalCompletedSales) || 0],
    ['Total Completed Bills', Number(data.summary.billCount) || 0],
    ['Average Bill Value (₹)', Number(data.summary.averageBillValue) || 0],
    ['Total Outstanding Balance (₹)', Number(data.summary.outstandingUdhaar) || 0],
    [],
    ['Collection Performance', 'Value (₹)'],
    ['Gross Collections', Number(data.summary.grossCollections) || 0],
    ['Reversed Collections', Number(data.summary.reversedCollections) || 0],
    ['Net Collections Received', Number(data.summary.netCollections) || 0],
    [],
    ['Sales Tender Breakdown', 'Amount (₹)', 'Bill Count'],
  ];

  data.summary.paymentModeTotals.forEach((pm) => {
    summaryAoa.push([formatPaymentModeUpper(pm.mode), pm.amount, pm.count]);
  });

  const summaryWs = XLSX.utils.aoa_to_sheet(summaryAoa);
  summaryWs['!cols'] = [{ wch: 32 }, { wch: 22 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(workbook, summaryWs, 'Summary');

  // --- Sheet 3: Credit Ledger ---
  const udhaarHeaders = [
    'Customer Name',
    'Phone',
    'Total Credit (₹)',
    'Total Collected (₹)',
    'Outstanding Balance (₹)',
    'Last Transaction Date',
  ];
  const udhaarRows = data.customers.map((c) => [
    sanitizeCellValue(c.name),
    sanitizeCellValue(c.phone || '—'),
    Number(c.total_udhaar) || 0,
    Number(c.total_received) || 0,
    Number(c.outstanding_balance) || 0,
    sanitizeCellValue(c.last_transaction_date || '—'),
  ]);
  const udhaarWs = XLSX.utils.aoa_to_sheet([udhaarHeaders, ...udhaarRows]);
  udhaarWs['!cols'] = [{ wch: 24 }, { wch: 16 }, { wch: 18 }, { wch: 18 }, { wch: 22 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(workbook, udhaarWs, 'Credit Ledger');

  // --- Sheet 4: Collections ---
  const collectionHeaders = [
    'Voucher Number',
    'Date',
    'Customer',
    'Amount (₹)',
    'Payment Mode',
    'Status',
    'Created By',
  ];
  const collectionRows = data.collections.map((col) => {
    const isReversed = col.is_reversed || col.entry_type === 'debit_reversal';
    return [
      sanitizeCellValue(`REC-${col.id.slice(0, 8).toUpperCase()}`),
      sanitizeCellValue(col.entry_date || col.created_at?.slice(0, 10)),
      sanitizeCellValue(col.customer?.name || col.customer_name || 'Walk-in'),
      Number(col.amount) || 0,
      sanitizeCellValue(formatPaymentModeUpper(col.payment_mode)),
      isReversed ? 'REVERSED' : 'ACTIVE',
      sanitizeCellValue(col.recorded_by_profile?.full_name || 'Staff'),
    ];
  });
  const collectionWs = XLSX.utils.aoa_to_sheet([collectionHeaders, ...collectionRows]);
  collectionWs['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(workbook, collectionWs, 'Collections');

  // --- Sheet 5: Product Sales ---
  const prodHeaders = [
    'Product Name',
    'Unit',
    'Quantity Sold',
    'Bill Count',
    'Total Sales (₹)',
  ];
  const prodRows = data.productSales.map((p) => [
    sanitizeCellValue(p.product_name),
    sanitizeCellValue(p.unit),
    Number(p.quantity_sold) || 0,
    Number(p.bill_count) || 0,
    Number(p.total_sales) || 0,
  ]);
  const prodWs = XLSX.utils.aoa_to_sheet([prodHeaders, ...prodRows]);
  prodWs['!cols'] = [{ wch: 28 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(workbook, prodWs, 'Product Sales');

  // Trigger browser download
  XLSX.writeFile(workbook, filename);
}
