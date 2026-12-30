import type { DataIssue, IssueCode, SourceRef } from '../types/report'

/** Fixed wording. Source text is never copied in, so a huge or hostile value cannot leak through. */
const ISSUE_MESSAGES: Readonly<Record<IssueCode, string>> = {
  'missing-field': 'This field is missing from the filing.',
  'wrong-type': 'This field has an unexpected data type.',
  'empty-text': 'This field is blank.',
  'invalid-date': 'This is not a real date in YYYY-MM-DD or DD/MM/YYYY form.',
  'invalid-financial-year': 'This is not a financial year in YYYY-YY form, such as 2021-22.',
  'unrecognized-form': 'This filing type is not recognized, so its details are not interpreted.',
  'unknown-unit': 'This unit is not a recognized form of rupees, lakhs or crores.',
  'unit-unavailable': 'This amount cannot be converted because its unit is missing or unknown.',
  'not-finite': 'This number is too large to represent.',
  'invalid-number': 'This text is not a plain decimal number, such as 402.9.',
  'not-whole-number': 'This count is not a whole number in the supported range.',
  'negative-not-allowed': 'This value cannot be negative.',
  'negative-revenue':
    'Revenue is reported as negative. Verify it against the filing. Revenue growth and margin are withheld.',
  'unsupported-precision': 'This amount is more precise than one paisa.',
  'ambiguous-precision':
    'This number is too large for its exact paise to survive being read as a JSON number.',
  'unsafe-range': 'This amount is too large to calculate exactly.',
  'not-an-object': 'This entry is not a filing record.',
  'no-usable-fields': 'This record has no usable filing type, date or financial year.',
}

export function isIssueCode(value: string): value is IssueCode {
  return Object.hasOwn(ISSUE_MESSAGES, value)
}

export function createIssue(
  code: IssueCode,
  path: string | null,
  source: SourceRef | null,
): DataIssue {
  return { code, path, message: ISSUE_MESSAGES[code], source }
}
