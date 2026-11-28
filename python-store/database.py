"""
database.py — الاتصال بقاعدة بيانات SQLite وإنشاء الجداول.

قرار مهم: المبالغ تُخزَّن كأعداد صحيحة بالهللة/السنت (مثلاً 12.50 تُخزَّن 1250)
حتى لا تظهر أخطاء التقريب الخاصة بالأرقام العشرية (0.1 + 0.2 != 0.3).
"""

import sqlite3
from datetime import datetime
from pathlib import Path

DB_FILE = Path(__file__).with_name("store.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    barcode     TEXT UNIQUE,
    name        TEXT NOT NULL,
    sale_price  INTEGER NOT NULL CHECK (sale_price >= 0),   -- سعر البيع بالهللة
    avg_cost    INTEGER NOT NULL DEFAULT 0,                 -- متوسط تكلفة الشراء بالهللة
    qty         INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0),-- الكمية في المخزن
    min_qty     INTEGER NOT NULL DEFAULT 5,                 -- حد التنبيه بانخفاض المخزون
    active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS purchases (                      -- فواتير الشراء
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier  TEXT NOT NULL,
    date      TEXT NOT NULL,
    total     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id INTEGER NOT NULL REFERENCES purchases(id),
    product_id  INTEGER NOT NULL REFERENCES products(id),
    qty         INTEGER NOT NULL CHECK (qty > 0),
    unit_cost   INTEGER NOT NULL CHECK (unit_cost >= 0)
);

CREATE TABLE IF NOT EXISTS sales (                          -- فواتير البيع
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    customer  TEXT,
    date      TEXT NOT NULL,
    total     INTEGER NOT NULL,
    paid      INTEGER NOT NULL,
    change    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sale_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id     INTEGER NOT NULL REFERENCES sales(id),
    product_id  INTEGER NOT NULL REFERENCES products(id),
    qty         INTEGER NOT NULL CHECK (qty > 0),
    unit_price  INTEGER NOT NULL,       -- سعر البيع وقت البيع
    unit_cost   INTEGER NOT NULL        -- التكلفة وقت البيع (لحساب الربح بدقة لاحقاً)
);

-- سجل كل حركة على المخزون (شراء، بيع، تسوية/تالف) — لا يُعدَّل ولا يُحذف
CREATE TABLE IF NOT EXISTS stock_movements (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id  INTEGER NOT NULL REFERENCES products(id),
    date        TEXT NOT NULL,
    change      INTEGER NOT NULL,       -- موجب = دخول، سالب = خروج
    kind        TEXT NOT NULL CHECK (kind IN ('purchase', 'sale', 'adjust')),
    ref_id      INTEGER,                -- رقم الفاتورة المرتبطة
    note        TEXT
);

CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements(product_id);
"""


def connect(path=DB_FILE):
    """يفتح الاتصال ويُنشئ الجداول إن لم تكن موجودة."""
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row          # الوصول للأعمدة بالاسم: row["name"]
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(SCHEMA)
    return conn


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


# ---------- تحويل المبالغ ----------

def to_cents(text):
    """'12.5' -> 1250 ، يرفع ValueError إن كان المبلغ غير صالح أو سالب."""
    value = round(float(str(text).replace(",", ".")) * 100)
    if value < 0:
        raise ValueError("المبلغ لا يمكن أن يكون سالباً")
    return value


def money(cents):
    """1250 -> '12.50'"""
    sign = "-" if cents < 0 else ""
    cents = abs(cents)
    return f"{sign}{cents // 100:,}.{cents % 100:02d}"


def seed_demo_data(conn):
    """يضيف منتجات وعمليات تجريبية إذا كانت القاعدة فارغة."""
    if conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]:
        return False
    # استيراد داخل الدالة لتجنب الاستيراد الدائري
    from inventory import add_product
    from operations import make_purchase, make_sale

    items = [
        ("6281000000014", "حليب 1 لتر", "6.50", 5),
        ("6281000000021", "خبز", "2.00", 10),
        ("6281000000038", "أرز 5 كغ", "42.00", 3),
        ("6281000000045", "سكر 2 كغ", "9.75", 5),
        ("6281000000052", "زيت 1.5 لتر", "16.50", 4),
        ("6281000000069", "مياه معدنية", "1.00", 24),
    ]
    ids = [add_product(conn, b, n, to_cents(p), min_qty=m) for b, n, p, m in items]
    costs = ["4.80", "1.60", "33.50", "8.10", "12.80", "0.55"]
    make_purchase(conn, "شركة التوريد الأولى",
                  [(pid, qty, to_cents(c)) for pid, qty, c in zip(ids, [40, 60, 15, 20, 12, 100], costs)])
    make_sale(conn, [(ids[0], 2), (ids[1], 3)], paid=to_cents("20"), customer=None)
    make_sale(conn, [(ids[2], 1), (ids[4], 1), (ids[5], 6)], paid=to_cents("70"), customer="أبو أحمد")
    return True
