# Money is stored as TEXT decimals and computed with big.js

Amounts, balances and rates are stored as TEXT decimal strings with up to 18 fractional digits (upstream `DECIMAL(36,18)`) and all arithmetic uses big.js. Integer minor units in SQLite's 64-bit INTEGER cannot hold that range and precision (crypto currencies, exchange rates), and JS floats lose cents. The cost is that SQL cannot add to a balance (`balance = balance + ?`), so every balance change is computed in JS inside `LedgerDO` (see ADR-0001), and sorting or summing amounts in SQL needs care.
