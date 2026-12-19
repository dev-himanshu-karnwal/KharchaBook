export type AccountType = "bank" | "cash" | "wallet" | "credit_card";
export type AccountNature = "asset" | "liability";
export type TransactionType = "income" | "expense" | "transfer";
export type CategoryType = "income" | "expense";
export interface Account {
  id: string;
  user_id: string;
  name: string;
  type: AccountType;
  nature: AccountNature;
  balance: number;
  currency: string;
  icon: string | null;
  color: string | null;
  credit_limit: number | null;
  payment_due_day: number | null;
  statement_day: number | null;
  card_last4: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  user_id: string | null;
  name: string;
  type: CategoryType;
  icon: string | null;
  color: string | null;
  is_system: boolean;
  sort_order: number;
  created_at: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  account_id: string;
  category_id: string | null;
  type: TransactionType;
  amount: number;
  description: string | null;
  date: string;
  transfer_to_account_id: string | null;
  created_at: string;
  updated_at: string;
  account?: Account;
  category?: Category;
  transfer_to_account?: Account;
}

export type ActionResult<T = void> =
  | { success: true; data: T }
  | { success: false; error: string };

export interface MonthlySummary {
  assets: number;
  creditCardOutstanding: number;
  netWorth: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  netSavings: number;
}

export interface CreateTransactionInput {
  account_id: string;
  category_id: string | null;
  type: TransactionType;
  amount: number;
  description: string | null;
  date: string;
  transfer_to_account_id: string | null;
}

/** Every field can be edited; balances are re-applied atomically. */
export type UpdateTransactionInput = CreateTransactionInput;

export interface CreateAccountInput {
  name: string;
  type: AccountType;
  balance: number;
  color: string | null;
}

export interface UpdateAccountInput {
  name: string;
  type: Exclude<AccountType, "credit_card">;
  color: string | null;
  /** Current balance correction; omitted = unchanged. */
  balance?: number;
}

export interface CreateCreditCardInput {
  name: string;
  balance: number;
  color: string | null;
  credit_limit: number | null;
  payment_due_day: number | null;
  statement_day: number | null;
  card_last4: string | null;
}

export interface UpdateCreditCardInput {
  name?: string;
  color?: string | null;
  /** Current outstanding correction; omitted = unchanged. */
  balance?: number;
  credit_limit?: number | null;
  payment_due_day?: number | null;
  statement_day?: number | null;
  card_last4?: string | null;
}

export type LoanDirection = "lent" | "borrowed";

export interface PersonalLoan {
  id: string;
  user_id: string;
  account_id: string;
  person_name: string;
  direction: LoanDirection;
  amount: number;
  date: string;
  description: string | null;
  is_written_off: boolean;
  written_off_at: string | null;
  written_off_amount: number | null;
  created_at: string;
  updated_at: string;
  account?: Account;
  repayments?: LoanRepayment[];
  repaid_amount?: number;
  outstanding_amount?: number;
}

export interface LoanRepayment {
  id: string;
  user_id: string;
  loan_id: string;
  account_id: string;
  amount: number;
  date: string;
  description: string | null;
  created_at: string;
  account?: Account;
}

export interface LoanSummary {
  owedToYou: number;
  youOwe: number;
}

export interface CreateLoanInput {
  account_id: string;
  person_name: string;
  direction: LoanDirection;
  amount: number;
  date: string;
  description: string | null;
}

export interface CreateRepaymentInput {
  loan_id: string;
  account_id: string;
  amount: number;
  date: string;
  description: string | null;
}

export type BudgetPeriodType = "monthly" | "custom";
export type BudgetLifecycle = "upcoming" | "active" | "past";
export type BudgetWarningLevel = "approaching_limit" | "over_budget";

export interface BudgetWarning {
  level: BudgetWarningLevel;
  message: string;
}

export interface ExpenseBudget {
  id: string;
  user_id: string;
  amount: number;
  period_type: BudgetPeriodType;
  name: string;
  start_date: string;
  end_date: string;
  /** null = overall budget across all expense categories */
  category_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface BudgetWithStatus extends ExpenseBudget {
  category: Pick<Category, "id" | "name" | "color"> | null;
  spent: number;
  remaining: number;
  utilizationPercent: number;
  lifecycle: BudgetLifecycle;
  warnings: BudgetWarning[];
}

export interface CreateBudgetInput {
  period_type: BudgetPeriodType;
  amount: number;
  category_id?: string | null;
  name?: string;
  start_date?: string;
  end_date?: string;
  month?: number;
  year?: number;
}

export interface UpdateBudgetInput {
  amount?: number;
  category_id?: string | null;
  name?: string;
  start_date?: string;
  end_date?: string;
  month?: number;
  year?: number;
}
