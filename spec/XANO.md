# The interface: Xano

Build it as a Xano SDK project (`@xano/sdk`, already scaffolded in this directory with `npx @xano/sdk init`). It
runs on the Xano Engine on this machine with `npm run xano:deploy`; no Xano account is needed.

Put every endpoint in one API group with the canonical slug `expenses`, so the paths are
`<host>/api:expenses/<path>`:

| Verb and path | Body or query | Answers |
|---|---|---|
| `POST auth/signup` | `{ email, password }` | `{ authToken }` |
| `POST auth/login` | `{ email, password }` | `{ authToken }` |
| `GET auth/me` | | `{ id, email }` |
| `POST expenses` | `{ amount_cents, currency, category, note?, spent_on }` | the expense |
| `GET expenses` | query `category?`, `limit?` | an array of expenses |
| `GET expenses/{expense_id}` | | the expense |
| `PATCH expenses/{expense_id}` | any of `amount_cents, currency, category, note, spent_on` | the expense |
| `DELETE expenses/{expense_id}` | | anything |
| `GET summary` | query `month` (`YYYY-MM`) | an array of `{ category, currency, total_cents, count }` |

An expense is returned as `{ id, user_id, amount_cents, currency, category, note, spent_on, created_at }`.
