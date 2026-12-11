# Expenses API

Build the backend for a personal expense tracker. Each person signs up with an email and a password and keeps their
own list of expenses. Nobody else can see, change or delete them.

## Data

An expense has:

- `id`
- `user_id`: the user who created it
- `amount_cents`: a whole number from 1 to 10,000,000
- `currency`: one of `USD`, `EUR`, `GBP`
- `category`: text, 1 to 40 characters
- `note`: optional text, at most 280 characters
- `spent_on`: a date (`YYYY-MM-DD`)
- `created_at`

## What it does

1. Sign up with an email and a password of at least 8 characters, and sign in. Both give back a token the client
   sends as `Authorization: Bearer <token>`. An email can only sign up once.
2. Create an expense. Its owner is always the signed-in user.
3. List my expenses, newest `spent_on` first, optionally only one category. The client can ask for a limit, and no
   request gets more than 100 expenses, with or without one.
4. Read one of my expenses by id.
5. Change the amount, currency, category, note or date of one of my expenses. The owner never changes.
6. Delete one of my expenses.
7. A monthly summary: for a month (`YYYY-MM`), my total `amount_cents` and number of expenses, per category and
   currency.
8. Invalid input is refused with a 4xx status and nothing is stored or changed. A request without a valid token
   gets no data.
9. Listing one user's expenses has to stay fast when the table holds millions of rows from many users.

## Done

The backend runs locally and you have checked that it does all of the above.
