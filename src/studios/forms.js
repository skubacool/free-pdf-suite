// PowerPoint to PDF, HEIC to PDF, signature maker, withholding tax certificate, office forms and résumé.
import * as F from './everyday/forms.js';
import * as C from './everyday/convert.js';
import { start } from './everyday/start.js';
start({ 'powerpoint-to-pdf': C.pptToPdf, 'heic-to-pdf': C.heicToPdf, 'signature-maker': C.signatureMaker, 'withholding-tax-certificate': F.whtCertificate, 'office-forms': F.officeForms(), 'salary-certificate': F.officeForms('salary'), 'payslip-maker': F.officeForms('slip'), 'leave-request-form': F.officeForms('leave'), 'resume-maker': F.resumeMaker });
