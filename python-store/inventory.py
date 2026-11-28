"""
inventory.py — إدارة المنتجات والمخزون.

- إضافة / تعديل / حذف (تعطيل) المنتجات
- البحث بالاسم أو الباركود
- عرض المخزون وقيمته وتنبيهات النقص
- تسوية المخزون (تالف، فقد، فرق جرد) مع تسجيل الحركة
"""

import sqlite3

from database import now


class StockError(Exception):
    """خطأ في عمليات المخزون (كمية غير كافية، منتج غير موجود...)."""


def add_product(conn, barcode, name, sale_price, min_qty=5):
    """يضيف منتجاً جديداً ويُرجع رقمه. sale_price بالهللة."""
    if not name.strip():
        raise StockError("اسم المنتج مطلوب")
    try:
        with conn:
            cur = conn.execute(
                "INSERT INTO products (barcode, name, sale_price, min_qty) VALUES (?, ?, ?, ?)",
                (barcode.strip() or None, name.strip(), sale_price, min_qty),
            )
        return cur.lastrowid
    except sqlite3.IntegrityError:
        raise StockError(f"الباركود {barcode} مستخدم لمنتج آخر") from None


def update_product(conn, product_id, name=None, sale_price=None, min_qty=None):
    p = get_product(conn, product_id)
    with conn:
        conn.execute(
            "UPDATE products SET name = ?, sale_price = ?, min_qty = ? WHERE id = ?",
            (name or p["name"],
             p["sale_price"] if sale_price is None else sale_price,
             p["min_qty"] if min_qty is None else min_qty,
             product_id),
        )


def delete_product(conn, product_id):
    """
    منتج له حركات سابقة لا يُحذف فعلياً (حتى لا تفسد الفواتير القديمة) بل يُعطَّل.
    يُرجع 'deleted' أو 'deactivated'.
    """
    get_product(conn, product_id)
    used = conn.execute("SELECT COUNT(*) FROM stock_movements WHERE product_id = ?", (product_id,)).fetchone()[0]
    with conn:
        if used:
            conn.execute("UPDATE products SET active = 0 WHERE id = ?", (product_id,))
            return "deactivated"
        conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
        return "deleted"


def get_product(conn, product_id):
    row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    if row is None:
        raise StockError(f"لا يوجد منتج برقم {product_id}")
    return row


def find_product(conn, key):
    """يبحث برقم المنتج أو الباركود (مطابقة تامة)، يُرجع صفاً أو None."""
    key = str(key).strip()
    row = conn.execute("SELECT * FROM products WHERE barcode = ? AND active = 1", (key,)).fetchone()
    if row is None and key.isdigit():
        row = conn.execute("SELECT * FROM products WHERE id = ? AND active = 1", (int(key),)).fetchone()
    return row


def search_products(conn, text=""):
    like = f"%{text.strip()}%"
    return conn.execute(
        "SELECT * FROM products WHERE active = 1 AND (name LIKE ? OR barcode LIKE ?) ORDER BY name",
        (like, like),
    ).fetchall()


def low_stock(conn):
    """المنتجات التي وصلت كميتها إلى حد التنبيه أو أقل."""
    return conn.execute(
        "SELECT * FROM products WHERE active = 1 AND qty <= min_qty ORDER BY qty"
    ).fetchall()


def stock_value(conn):
    """(قيمة المخزون بالتكلفة، قيمته بسعر البيع) بالهللة."""
    row = conn.execute(
        "SELECT COALESCE(SUM(qty * avg_cost), 0), COALESCE(SUM(qty * sale_price), 0) FROM products WHERE active = 1"
    ).fetchone()
    return row[0], row[1]


def adjust_stock(conn, product_id, change, note):
    """
    تسوية يدوية: change سالب للتالف/الفقد، موجب لزيادة وُجدت في الجرد.
    تُسجَّل كحركة من نوع 'adjust'.
    """
    p = get_product(conn, product_id)
    if change == 0:
        raise StockError("الكمية يجب ألا تكون صفراً")
    if p["qty"] + change < 0:
        raise StockError(f"لا يمكن خصم {-change}؛ المتوفر {p['qty']} فقط")
    with conn:
        conn.execute("UPDATE products SET qty = qty + ? WHERE id = ?", (change, product_id))
        record_movement(conn, product_id, change, "adjust", None, note)


def record_movement(conn, product_id, change, kind, ref_id, note=None):
    """تُستدعى داخل معاملة مفتوحة (with conn) من الدوال الأخرى."""
    conn.execute(
        "INSERT INTO stock_movements (product_id, date, change, kind, ref_id, note) VALUES (?, ?, ?, ?, ?, ?)",
        (product_id, now(), change, kind, ref_id, note),
    )


def movements(conn, product_id, limit=20):
    return conn.execute(
        "SELECT * FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT ?",
        (product_id, limit),
    ).fetchall()
