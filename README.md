# KharchaBook

Personal finance tracker for tracking income, expenses, accounts, credit cards, and personal loans. Built for INR-first budgeting with a clean dashboard and per-user data isolation via Supabase.

## Features

- **Dashboard**: this month's income, expenses, savings and net worth, spending by category, account balances, card bills that are due soon or overdue, loans and recent activity
- **Trends**: month-by-month cash flow over 6, 12 or 24 months, with averages, savings rate and the categories that changed most
- **Transactions**: income, expenses and transfers, all fully editable (amount, account, type, date). Balance updates run inside one database transaction.
- **Accounts**: bank accounts, cash and wallets, which you can edit, correct the balance of, deactivate or delete
- **Credit cards**: outstanding, limit and utilization, plus bills. Each bill has its period, generation date, due date and amount, what is still due and the spends not yet billed. You can pay a bill from another account.
- **Budgets**: overall or per-category budgets for a period, with warnings while you add an expense
- **Loans**: money you lent or borrowed, repayments and write-offs
- **Categories**: system and custom categories with icons and colors
- **Settings**: change email or password, choose light, dark or system theme, sign out everywhere, delete your account
- **Installable**: add it to your phone's home screen. It opens full-screen with its own icon.

### Credit card billing cycle

With a bill generation day of _S_, each bill covers spends from day _S_ of the previous month to day _S − 1_ of this month. **Anything dated on day _S_ or later goes on the next bill.** If a month has no day _S_, the bill is generated on that month's last day. The due date is the first payment due day after the bill is generated. Card payments are recorded as transfers, so they are not counted as expenses.

## Tech stack

| Layer     | Tools                                                                           |
| --------- | ------------------------------------------------------------------------------- |
| Framework | [Next.js 16](https://nextjs.org/) (App Router), [React 19](https://react.dev/)  |
| Styling   | [Tailwind CSS 4](https://tailwindcss.com/), [shadcn/ui](https://ui.shadcn.com/) |
| Backend   | [Supabase](https://supabase.com/) (Postgres, Auth, Row Level Security)          |
| Language  | TypeScript                                                                      |
| Tooling   | ESLint, Prettier, Husky                                                         |

## Prerequisites

- Node.js ≥ 24
- pnpm ≥ 10
- A [Supabase](https://supabase.com/) project

## Getting started

### 1. Clone and install

```bash
git clone https://github.com/dev-himanshu-karnwal/KharchaBook.git
cd KharchaBook
pnpm install
pnpm setup   # configure Husky git hooks
```

### 2. Environment variables

Create `.env.local` (or `.env`) in the project root:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
# The public URL of the app. Used in sign-up, password reset and email change links.
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

You can find these values in **Supabase Dashboard → Project Settings → API**. Use the publishable (anon) key. Never put the service role key in client code.

In **Supabase Dashboard → Authentication → URL Configuration**, set the Site URL. Then add `<your site>/auth/callback` (and `http://localhost:3000/auth/callback` for local development) to **Redirect URLs**. Without these, the links in confirmation and password-reset emails will not work.

### 3. Database setup

Apply the SQL migrations in `supabase/migrations/` to your Supabase project, in filename order:

1. `20260513000000_initial_schema.sql`
2. `20260624000000_category_maintenance_rpcs.sql`
3. `20260624100000_add_expense_categories_rpc.sql`
4. `20260624200000_remove_recurring_transactions.sql`
5. `20260624210000_personal_loans.sql`
6. `20260705140000_loan_write_off.sql`
7. `20260705150000_credit_card_accounting.sql`
8. `20260705160000_expense_budgets.sql`
9. `20260718120000_fix_loan_credit_card_balance_signs.sql`
10. `20260901000000_multi_user_backfill_and_hardening.sql`
11. `20261219000000_atomic_ledger_budgets_cards.sql`: functions that create, edit and delete transactions, loans and repayments in one step, per-category budgets, the database totals used by Home and Trends, card bill data and account deletion

Run them via the Supabase CLI (`supabase db push`) or paste each file into **Supabase Dashboard → SQL Editor**.

### 4. Create a user

Sign up at `/signup`. If email confirmation is turned on in your Supabase project, confirm the address from the email first. If you forget your password, use **Forgot password?** on the sign-in page.

### 5. Run the dev server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) and sign in.

The development server compiles each page the first time you open it, so it feels slower than the real app. To check speed, run `pnpm build && pnpm start`.

## Scripts

| Command                        | Description                       |
| ------------------------------ | --------------------------------- |
| `pnpm dev`                     | Start the development server      |
| `pnpm build`                   | Production build                  |
| `pnpm start`                   | Start the production server       |
| `pnpm lint`                    | Run ESLint                        |
| `pnpm typecheck`               | Type-check with TypeScript        |
| `pnpm test`                    | Run unit tests (Node test runner) |
| `pnpm format`                  | Format with Prettier              |
| `pnpm categories:list`         | List categories in the database   |
| `pnpm categories:add-expense`  | Seed default expense categories   |
| `pnpm categories:prune-unused` | Remove unused custom categories   |

Category maintenance scripts read from `.env.local` (see `scripts/lib/supabase-env.mjs`).

## Project structure

```
src/
├── actions/          # Server actions (accounts, transactions, loans, etc.)
├── app/
│   ├── (app)/        # Authenticated routes (dashboard, transactions, …)
│   └── (auth)/       # Sign in, sign up, password reset
├── components/       # UI components by feature
├── lib/              # Types, utilities, domain logic (tests in lib/__tests__)
└── utils/supabase/   # Supabase client helpers (browser, server, middleware)

supabase/migrations/  # Postgres schema and RPC migrations
scripts/              # Category maintenance CLI tools
```
