// Everyday tools that make or read codes, documents and files.
import * as C from './everyday/codes.js';
import * as Z from './everyday/files.js';
import * as D from './everyday/docs.js';
import { mailMerge } from './everyday/mail.js';
import { start } from './everyday/start.js';
start({ 'promptpay-qr': C.promptPay, 'qr-code-reader': C.codeReader, 'barcode-labels': C.labels, 'zip-files': Z.zip, 'excel-tools': Z.sheets, 'mail-merge-pdf': mailMerge, 'quotation-invoice-maker': D.salesDocs, 'parcel-label-maker': D.parcels, 'calendar-maker': D.calendar, 'split-bill': D.billSplit });
