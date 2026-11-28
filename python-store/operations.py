"""
operations.py — عمليات البيع والشراء والتقارير.

الشراء:
  - يزيد كمية المخزون
  - يحدّث متوسط التكلفة المرجّح:
        المتوسط الجديد = (الكمية الحالية × المتوسط الحالي + الكمية المشتراة × سعر الشراء)
                         ÷ (الكمية الحالية + الكمية المشتراة)
البيع:
  - يتحقق من توفر الكمية قبل البيع
  - يخصم من المخزون ويحفظ التكلفة وقت البيع على كل سطر
    (لذلك يبقى ربح الفواتير القديمة صحيحاً حتى لو تغيّرت التكلفة لاحقاً)

كل فاتورة تُنفَّذ في معاملة واحدة: إما أن تُحفظ كلها أو لا يُحفظ منها شيء.
"""

from database import now
from inventory import StockError, get_product, record_movement


# ------------------------------------------------------------------ الشراء

def make_purchase(conn, supplier, lines):
    """
    lines: قائمة من (product_id, qty, unit_cost) — unit_cost بالهللة.
    يُرجع رقم فاتورة الشراء.
    """
    if not lines:
        raise StockError("الفاتورة فارغة")
    if not supplier.strip():
        raise StockError("اسم المورد مطلوب")
    for pid, qty, cost in lines:
        get_product(conn, pid)
        if qty <= 0 or cost < 0:
            raise StockError("الكمية يجب أن تكون أكبر من صفر والتكلفة غير سالبة")

    total = sum(qty * cost for _, qty, cost in lines)
    with conn:
        cur = conn.execute(
            "INSERT INTO purchases (supplier, date, total) VALUES (?, ?, ?)",
            (supplier.strip(), now(), total),
        )
        purchase_id = cur.lastrowid
        for pid, qty, cost in lines:
            p = get_product(conn, pid)   # نعيد القراءة: قد يتكرر المنتج في نفس الفاتورة
            new_qty = p["qty"] + qty
            new_avg = round((p["qty"] * p["avg_cost"] + qty * cost) / new_qty)
            conn.execute(
                "INSERT INTO purchase_items (purchase_id, product_id, qty, unit_cost) VALUES (?, ?, ?, ?)",
                (purchase_id, pid, qty, cost),
            )
            conn.execute("UPDATE products SET qty = ?, avg_cost = ? WHERE id = ?", (new_qty, new_avg, pid))
            record_movement(conn, pid, qty, "purchase", purchase_id)
    return purchase_id


# ------------------------------------------------------------------ البيع

def sale_total(conn, lines):
    """إجمالي السلة بالهللة. lines: [(product_id, qty)]"""
    return sum(get_product(conn, pid)["sale_price"] * qty for pid, qty in lines)


def make_sale(conn, lines, paid, customer=None):
    """
    lines: قائمة من (product_id, qty). paid: المبلغ المدفوع بالهللة.
    يُرجع (رقم الفاتورة، الباقي).
    """
    if not lines:
        raise StockError("السلة فارغة")

    # دمج الأسطر المتكررة لنفس المنتج ثم التحقق من الكميات
    merged = {}
    for pid, qty in lines:
        if qty <= 0:
            raise StockError("الكمية يجب أن تكون أكبر من صفر")
        merged[pid] = merged.get(pid, 0) + qty
    for pid, qty in merged.items():
        p = get_product(conn, pid)
        if p["qty"] < qty:
            raise StockError(f"الكمية غير كافية من «{p['name']}»: المطلوب {qty} والمتوفر {p['qty']}")

    total = sale_total(conn, merged.items())
    if paid < total:
        raise StockError(f"المبلغ المدفوع أقل من الإجمالي ({total / 100:.2f})")
    change = paid - total

    with conn:
        cur = conn.execute(
            "INSERT INTO sales (customer, date, total, paid, change) VALUES (?, ?, ?, ?, ?)",
            (customer or None, now(), total, paid, change),
        )
        sale_id = cur.lastrowid
        for pid, qty in merged.items():
            p = get_product(conn, pid)
            conn.execute(
                "INSERT INTO sale_items (sale_id, product_id, qty, unit_price, unit_cost) VALUES (?, ?, ?, ?, ?)",
                (sale_id, pid, qty, p["sale_price"], p["avg_cost"]),
            )
            conn.execute("UPDATE products SET qty = qty - ? WHERE id = ?", (qty, pid))
            record_movement(conn, pid, -qty, "sale", sale_id)
    return sale_id, change


# ------------------------------------------------------------------ الفواتير

def get_sale(conn, sale_id):
    head = conn.execute("SELECT * FROM sales WHERE id = ?", (sale_id,)).fetchone()
    if head is None:
        raise StockError(f"لا توجد فاتورة بيع برقم {sale_id}")
    items = conn.execute(
        """SELECT si.*, p.name FROM sale_items si JOIN products p ON p.id = si.product_id
           WHERE si.sale_id = ? ORDER BY si.id""",
        (sale_id,),
    ).fetchall()
    return head, items


def get_purchase(conn, purchase_id):
    head = conn.execute("SELECT * FROM purchases WHERE id = ?", (purchase_id,)).fetchone()
    if head is None:
        raise StockError(f"لا توجد فاتورة شراء برقم {purchase_id}")
    items = conn.execute(
        """SELECT pi.*, p.name FROM purchase_items pi JOIN products p ON p.id = pi.product_id
           WHERE pi.purchase_id = ? ORDER BY pi.id""",
        (purchase_id,),
    ).fetchall()
    return head, items


def list_sales(conn, limit=20):
    return conn.execute("SELECT * FROM sales ORDER BY id DESC LIMIT ?", (limit,)).fetchall()


def list_purchases(conn, limit=20):
    return conn.execute("SELECT * FROM purchases ORDER BY id DESC LIMIT ?", (limit,)).fetchall()


# ------------------------------------------------------------------ التقارير

def profit_report(conn, date_from, date_to):
    """
    تقرير الأرباح بين تاريخين (YYYY-MM-DD، شاملين).
    الربح = المبيعات − تكلفة البضاعة المباعة (بالتكلفة المحفوظة وقت البيع).
    """
    args = (date_from, date_to + " 23:59:59")
    row = conn.execute(
        """SELECT COUNT(DISTINCT s.id)                       AS invoices,
                  COALESCE(SUM(si.qty * si.unit_price), 0)   AS sales,
                  COALESCE(SUM(si.qty * si.unit_cost), 0)    AS cost
           FROM sales s JOIN sale_items si ON si.sale_id = s.id
           WHERE s.date BETWEEN ? AND ?""",
        args,
    ).fetchone()
    purchases = conn.execute(
        "SELECT COALESCE(SUM(total), 0) FROM purchases WHERE date BETWEEN ? AND ?", args
    ).fetchone()[0]
    top = conn.execute(
        """SELECT p.name, SUM(si.qty) AS qty,
                  SUM(si.qty * si.unit_price) AS sales,
                  SUM(si.qty * (si.unit_price - si.unit_cost)) AS profit
           FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id
           WHERE s.date BETWEEN ? AND ?
           GROUP BY si.product_id ORDER BY profit DESC LIMIT 10""",
        args,
    ).fetchall()
    profit = row["sales"] - row["cost"]
    margin = (profit / row["sales"] * 100) if row["sales"] else 0.0
    return {
        "invoices": row["invoices"],
        "sales": row["sales"],
        "cost": row["cost"],
        "profit": profit,
        "margin": margin,
        "purchases": purchases,
        "top": top,
    }
