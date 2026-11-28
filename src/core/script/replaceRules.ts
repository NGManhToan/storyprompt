/* Quy tắc Tìm & Thay mặc định: sao từ data/replace_rules.json của app "Kịch bản fin". */
import type { ReplaceRule } from './findReplace.js';

export const DEFAULT_REPLACE_RULES: ReplaceRule[] = [
  {
    "id": "rule_suv",
    "find": "SUV",
    "replace": "es you vee",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_apr",
    "find": "APR",
    "replace": "ay pee are",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_401k",
    "find": "401(k)",
    "replace": "four oh one k",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": false
  },
  {
    "id": "rule_ira",
    "find": "IRA",
    "replace": "eye are ay",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_fica",
    "find": "FICA",
    "replace": "fy kuh",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_lcd",
    "find": "LCD",
    "replace": "el see dee",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_aca",
    "find": "ACA",
    "replace": "ay cee ay",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_piti",
    "find": "PITI",
    "replace": "pee eye tee eye",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_irs",
    "find": "IRS",
    "replace": "i r s",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_ach",
    "find": "ACH",
    "replace": "automated clearing house",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_led",
    "find": "LED",
    "replace": "el ee dee",
    "enabled": true,
    "caseSensitive": true,
    "wholeWord": true
  },
  {
    "id": "rule_usb",
    "find": "USB",
    "replace": "you ess bee",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  },
  {
    "id": "rule_am",
    "find": "AM",
    "replace": "ay em",
    "enabled": true,
    "caseSensitive": true,
    "wholeWord": true
  },
  {
    "id": "rule_pm",
    "find": "PM",
    "replace": "pee em",
    "enabled": true,
    "caseSensitive": true,
    "wholeWord": true
  },
  {
    "id": "rule_sqlite",
    "find": "sqlite",
    "replace": "local database",
    "enabled": true,
    "caseSensitive": false,
    "wholeWord": true
  }
];
