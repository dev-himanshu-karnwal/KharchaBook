/**
 * Shared PostgREST select strings. Joined accounts/categories pull only the
 * columns the UI shows, which keeps big ledgers light on the wire.
 */
const ACCOUNT_REF = "id, name, color, type, nature";
const CATEGORY_REF = "id, name, color, type, icon, is_system";

export const TRANSACTION_SELECT =
  "id, user_id, account_id, category_id, type, amount, description, date, transfer_to_account_id, created_at, updated_at, " +
  `account:accounts!transactions_account_id_fkey(${ACCOUNT_REF}), ` +
  `category:categories(${CATEGORY_REF}), ` +
  `transfer_to_account:accounts!transactions_transfer_to_account_id_fkey(${ACCOUNT_REF})`;
