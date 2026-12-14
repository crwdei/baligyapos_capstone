import { DB } from "./db";

export type CustomerRow = {
  id: number;
  name: string;
  phone: string | null;
  balance_cents: number;
  created_at: string;
};

export async function getOrCreateCustomerByName(
  db: DB,
  nameRaw: string
): Promise<CustomerRow> {
  const name = nameRaw.trim();
  if (!name) throw new Error("Customer name required");

  // Case-insensitive lookup first so "juan" matches existing "Juan"
  const existing = await db.getFirstAsync<CustomerRow>(
    `SELECT id, name, phone, balance_cents, created_at
     FROM customers
     WHERE name = ? COLLATE NOCASE
     ORDER BY id ASC
     LIMIT 1`,
    [name]
  );
  if (existing) return existing;

  const now = new Date().toISOString();

  // INSERT OR IGNORE is atomic — only one wins on concurrent UTANG checkouts
  // for the same new customer name. The other silently does nothing.
  await db.runAsync(
    "INSERT OR IGNORE INTO customers(name, phone, balance_cents, created_at) VALUES(?,?,?,?)",
    [name, null, 0, now]
  );

  const row = await db.getFirstAsync<CustomerRow>(
    `SELECT id, name, phone, balance_cents, created_at
     FROM customers
     WHERE name = ? COLLATE NOCASE
     ORDER BY id ASC
     LIMIT 1`,
    [name]
  );

  if (!row) throw new Error("Failed to create customer");
  return row;
}

export async function syncCustomerBalance(
  db: DB,
  customerId: number
): Promise<void> {
  // We compute the exact balance from the sum of all unpaid UTANG receipts.
  // This prevents any drift or negative balance bugs permanently.
  const result = await db.runAsync(
    `UPDATE customers
     SET balance_cents = COALESCE(
       (SELECT SUM(total_cents - IFNULL(utang_paid_cents, 0))
        FROM transactions
        WHERE customer_id = ?
          AND payment_type = 'UTANG'
          AND status = 'COMPLETED'
          AND (total_cents - IFNULL(utang_paid_cents, 0)) > 0
       ), 0)
     WHERE id = ?`,
    [customerId, customerId]
  );

  if (result.changes === 0) throw new Error(`Customer not found: id=${customerId}`);
}

export async function getCustomer(
  db: DB,
  customerId: number
): Promise<CustomerRow | null> {
  return db.getFirstAsync<CustomerRow>(
    `SELECT id, name, phone, balance_cents, created_at
     FROM customers
     WHERE id = ?`,
    [customerId]
  );
}

// FIX: removed hard limit of 50 — a store with 60+ customers would silently
// truncate. Callers that want pagination should pass an explicit limit.
// Default is now effectively unbounded for normal sari-sari store sizes.
export async function listCustomers(
  db: DB,
  limit = 500
): Promise<CustomerRow[]> {
  return db.getAllAsync<CustomerRow>(
    `SELECT id, name, phone, balance_cents, created_at
     FROM customers
     ORDER BY name ASC
     LIMIT ?`,
    [limit]
  );
}

export async function searchCustomers(
  db: DB,
  q: string,
  limit = 100
): Promise<CustomerRow[]> {
  const query = q.trim();
  if (!query) return listCustomers(db, limit);

  return db.getAllAsync<CustomerRow>(
    `SELECT id, name, phone, balance_cents, created_at
     FROM customers
     WHERE name LIKE ?
     ORDER BY name ASC
     LIMIT ?`,
    [`%${query}%`, limit]
  );
}

// ✅ FIX: Optimized query that fetches customers with transaction counts in a single query
// Eliminates N+1 problem by using LEFT JOIN and GROUP BY instead of separate queries per customer
export async function listCustomersWithUnpaidCount(
  db: DB,
  limit = 200
): Promise<Array<CustomerRow & { unpaid_txn_count: number }>> {
  return db.getAllAsync<CustomerRow & { unpaid_txn_count: number }>(
    `SELECT 
       c.id,
       c.name,
       c.phone,
       c.balance_cents,
       c.created_at,
       COUNT(CASE 
         WHEN t.payment_type = 'UTANG' 
         AND t.status = 'COMPLETED'
         AND COALESCE(t.utang_paid_cents, 0) < t.total_cents 
         THEN 1 
       END) as unpaid_txn_count
     FROM customers c
     LEFT JOIN transactions t ON t.customer_id = c.id
     GROUP BY c.id, c.name, c.phone, c.balance_cents, c.created_at
     ORDER BY c.name COLLATE NOCASE ASC
     LIMIT ?`,
    [limit]
  );
}

// ✅ FIX: Filtered version for date range queries
export async function listCustomersWithUnpaidCountFiltered(
  db: DB,
  fromDate: string | null,
  toDate: string | null,
  limit = 200
): Promise<Array<CustomerRow & { unpaid_txn_count: number }>> {
  const args: any[] = [];
  let whereClause = "t.payment_type = 'UTANG' AND t.status = 'COMPLETED' AND COALESCE(t.utang_paid_cents, 0) < t.total_cents";

  if (fromDate) {
    whereClause += " AND t.sale_date >= ?";
    args.push(fromDate);
  }
  if (toDate) {
    whereClause += " AND t.sale_date <= ?";
    args.push(toDate);
  }

  args.push(limit);

  return db.getAllAsync<CustomerRow & { unpaid_txn_count: number }>(
    `SELECT 
       c.id,
       c.name,
       c.phone,
       COALESCE(SUM(t.total_cents - COALESCE(t.utang_paid_cents, 0)), 0) AS balance_cents,
       c.created_at,
       COUNT(t.id) as unpaid_txn_count
     FROM customers c
     INNER JOIN transactions t
       ON t.customer_id = c.id
       AND ${whereClause}
     GROUP BY c.id, c.name, c.phone, c.created_at
     ORDER BY c.name COLLATE NOCASE ASC
     LIMIT ?`,
    args
  );
}