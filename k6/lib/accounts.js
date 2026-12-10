// Accounts the cloud scripts log in with, in order of preference:
//   1. ACCOUNTS_FILE   absolute path to a JSON file {"accounts":[{"email","password"}, ...]}
//                      (cloud-workflow.js prints it as an "ACCOUNTS_JSON ..." line; run-cloud-suite.sh saves it)
//   2. ACCOUNT1_EMAIL / ACCOUNT1_PASSWORD [/ ACCOUNT2_*]
//   3. none: the script signs up its own accounts
const fromFile = __ENV.ACCOUNTS_FILE ? JSON.parse(open(__ENV.ACCOUNTS_FILE)) : null;

export function configuredAccounts() {
  if (fromFile && Array.isArray(fromFile.accounts)) return fromFile.accounts;
  const out = [];
  for (const n of [1, 2, 3]) {
    if (__ENV[`ACCOUNT${n}_EMAIL`]) out.push({ email: __ENV[`ACCOUNT${n}_EMAIL`], password: __ENV[`ACCOUNT${n}_PASSWORD`] });
  }
  return out;
}
