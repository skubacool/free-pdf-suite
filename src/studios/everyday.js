// Everyday tools that need no libraries. The page says which one with <div id="app" data-app="...">.
import * as S from './everyday/simple.js';
import * as M from './everyday/more.js';
import { start } from './everyday/start.js';
start({ 'baht-text': S.bahtText, 'tax-calculator': S.taxCalc, 'date-calculator': S.dates, 'land-area-converter': S.land, 'thai-keyboard-fixer': S.keyboard, 'text-tools': S.textTools, 'loan-calculator': S.loans, 'percentage-calculator': S.percent, 'unit-converter': S.units, 'password-generator': S.passwords,
  'income-tax-calculator': M.incomeTax, 'overtime-severance-calculator': M.pay, 'electricity-cost-calculator': M.electricity, 'fuel-cost-calculator': M.fuel, 'random-picker': M.picker, 'online-timer': M.timer, 'email-signature-maker': M.emailSignature, 'meeting-time-planner': M.worldTime, 'savings-calculator': M.savings, 'gpa-calculator': M.gpa, 'bmi-calculator': M.bmi });
