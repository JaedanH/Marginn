export type SafetySeverity = 'block' | 'warn';

export interface SafetyFinding {
  code: string;
  severity: SafetySeverity;
  title: string;
  reason: string;
}

export interface SafetyInput {
  title: string;
  description: string;
  category: string;
  brand: string;
}

export interface SafetyReport {
  findings: SafetyFinding[];
  blocks: SafetyFinding[];
  warnings: SafetyFinding[];
}

interface Rule {
  code: string;
  severity: SafetySeverity;
  title: string;
  reason: string;
  pattern: RegExp;
  /** When this pattern is also present, the finding is skipped. */
  unless?: RegExp;
}

const RULES: Rule[] = [
  {
    code: 'weapon',
    severity: 'block',
    title: 'Weapon or knife',
    reason: 'eBay UK and charity shops do not list weapons, knives, or similar items. Remove it from the sale.',
    pattern: /\b(knife|knives|dagger|sword|machete|firearm|handgun|rifle|shotgun|ammunition|\bammo\b|pepper spray|knuckle|taser|stun gun|crossbow|flick knife|zombie knife)\b/i,
  },
  {
    code: 'counterfeit',
    severity: 'block',
    title: 'Counterfeit red flag',
    reason: 'The wording looks like a counterfeit or replica. Charity shops and eBay UK cannot list counterfeit goods.',
    pattern: /\b(counterfeit|replica|superclone|fake|1:1|aaa quality|mirror quality|unauthori[sz]ed copy|knock-?off)\b/i,
  },
  {
    code: 'recalled',
    severity: 'block',
    title: 'Recalled goods',
    reason: 'Recalled products must not be resold. Check the OPSS product safety alerts before this goes anywhere near a listing.',
    pattern: /\b(recalled|product recall)\b/i,
  },
  {
    code: 'hazard',
    severity: 'block',
    title: 'Hazardous goods',
    reason: 'Hazardous goods (fuels, asbestos, fireworks, and similar) are not a charity-rail or eBay UK listing.',
    pattern: /\b(asbestos|firework|butane|petrol|gasoline|lighter fluid|hydrofluoric)\b/i,
  },
  {
    code: 'ivory',
    severity: 'block',
    title: 'Ivory or endangered material',
    reason: 'Ivory, tortoiseshell, and other endangered-species materials are banned from sale under UK ivory and wildlife rules.',
    pattern: /\b(ivory|rhino horn|rhinoceros|tortoiseshell|turtle shell)\b/i,
  },
  {
    code: 'medicine',
    severity: 'block',
    title: 'Medicine or medical sharps',
    reason: 'Prescription medicines, controlled drugs, and hypodermic needles are not for resale.',
    pattern: /\b(prescription|controlled drug|hypodermic|syringe|insulin pen)\b/i,
  },
  {
    code: 'electrical',
    severity: 'warn',
    title: 'Untested electrical',
    reason: 'Untested electricals need a PAT check, with a pass sticker, before they are sold. This warning can be dismissed once that is done.',
    pattern: /\b(kettle|toaster|hairdryer|hair dryer|charger|lamp|heater|iron|cable|adapter|microwave|hoover|vacuum)\b/i,
    unless: /\bpat (tested|pass|passed)\b/i,
  },
  {
    code: 'medical-device',
    severity: 'warn',
    title: 'Medical device',
    reason: 'Medical devices need a working check and must not be sold if they are incomplete or prescribed to someone. Dismiss this only after that check.',
    pattern: /\b(hearing aid|blood pressure|tens machine|cpap|defibrillator|medical device)\b/i,
  },
  {
    code: 'age-restricted',
    severity: 'warn',
    title: 'Age-restricted item',
    reason: 'Alcohol, tobacco, vapes, and 18-rated goods are age-restricted. Charity shops usually do not sell them, and eBay UK has extra rules. Dismiss only if this shop is allowed to sell it.',
    pattern: /\b(alcohol|whisky|whiskey|vodka|tobacco|cigarette|vape|e-cigarette|18 rated|lottery ticket)\b/i,
  },
];

export function checkProhibited(input: SafetyInput): SafetyReport {
  const haystack = [input.title, input.description, input.category, input.brand].join('\n');
  const findings = RULES.filter((rule) => rule.pattern.test(haystack) && !(rule.unless && rule.unless.test(haystack)))
    .map((rule) => ({
      code: rule.code,
      severity: rule.severity,
      title: rule.title,
      reason: rule.reason,
    }));
  return {
    findings,
    blocks: findings.filter((row) => row.severity === 'block'),
    warnings: findings.filter((row) => row.severity === 'warn'),
  };
}

export function publishBlocked(report: SafetyReport, dismissedWarnings: readonly string[]): SafetyFinding | null {
  if (report.blocks.length > 0) return report.blocks[0] ?? null;
  const open = report.warnings.find((row) => !dismissedWarnings.includes(row.code));
  return open ?? null;
}
