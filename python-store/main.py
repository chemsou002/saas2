"""
main.py — الواجهة الرسومية للمتجر (PyQt5).

التشغيل:
    pip install PyQt5
    python main.py            # تشغيل عادي (ينشئ store.db بجانب الملفات)
    python main.py --demo     # مع بيانات تجريبية إذا كانت القاعدة فارغة

الملفات الأخرى:
    database.py    قاعدة بيانات SQLite
    inventory.py   المنتجات والمخزون
    operations.py  البيع والشراء والتقارير
"""

import sys

from PyQt5.QtCore import QDate, Qt, QTimer
from PyQt5.QtGui import QColor, QFont, QKeySequence
from PyQt5.QtWidgets import (QAbstractItemView, QAction, QApplication, QComboBox, QCompleter, QDateEdit, QDialog,
                             QDialogButtonBox, QDoubleSpinBox, QFormLayout, QFrame, QGridLayout, QGroupBox,
                             QHBoxLayout, QHeaderView, QLabel, QLineEdit, QMainWindow, QMessageBox, QPushButton,
                             QShortcut, QSpinBox, QTableWidget, QTableWidgetItem, QTabWidget, QVBoxLayout, QWidget)

import database
from database import money
from inventory import (StockError, add_product, adjust_stock, delete_product, find_product, get_product,
                       low_stock, movements, search_products, stock_value, update_product)
from operations import (get_purchase, get_sale, list_purchases, list_sales, make_purchase, make_sale,
                        profit_report, sale_total)

# ============================================================ المظهر

STYLE = """
QWidget { font-size: 14px; }
QMainWindow, QDialog { background: #f7f8fa; }
QTabWidget::pane { border: 1px solid #e3e6eb; border-radius: 8px; background: #ffffff; top: -1px; }
QTabBar::tab { padding: 10px 22px; margin: 0 2px; border: 1px solid transparent; border-bottom: none;
               border-top-left-radius: 8px; border-top-right-radius: 8px; color: #5b6472; }
QTabBar::tab:selected { background: #ffffff; border-color: #e3e6eb; color: #0f766e; font-weight: bold; }
QPushButton { padding: 7px 14px; border: 1px solid #cfd4dc; border-radius: 6px; background: #ffffff; }
QPushButton:hover { background: #f1f3f6; }
QPushButton:disabled { color: #a0a7b3; }
QPushButton#primary { background: #0f766e; color: white; border-color: #0f766e; font-weight: bold; }
QPushButton#primary:hover { background: #0b5f58; }
QPushButton#danger { color: #b91c1c; border-color: #e7b4b4; }
QLineEdit, QSpinBox, QDoubleSpinBox, QComboBox, QDateEdit { padding: 6px 8px; border: 1px solid #cfd4dc;
               border-radius: 6px; background: white; }
QSpinBox, QDoubleSpinBox, QDateEdit { padding: 4px 6px; min-width: 90px; min-height: 22px; }
QSpinBox::up-button, QDoubleSpinBox::up-button, QSpinBox::down-button, QDoubleSpinBox::down-button { width: 18px; }
QLineEdit:focus, QSpinBox:focus, QDoubleSpinBox:focus, QComboBox:focus { border: 2px solid #0f766e; }
QLineEdit#scan { font-size: 18px; padding: 10px; border: 2px solid #0f766e; }
QTableWidget { border: 1px solid #e3e6eb; border-radius: 6px; gridline-color: #eceef2; background: white;
               alternate-background-color: #fafbfc; selection-background-color: #e3f3f1; selection-color: #14181f; }
QHeaderView::section { background: #f1f3f6; padding: 7px; border: none; border-bottom: 1px solid #e3e6eb;
               font-weight: bold; color: #5b6472; }
QGroupBox { border: 1px solid #e3e6eb; border-radius: 8px; margin-top: 14px; padding: 12px; background: white; }
QGroupBox::title { subcontrol-origin: margin; subcontrol-position: top right; padding: 0 8px; color: #5b6472; }
QLabel#total { font-size: 34px; font-weight: bold; color: #14181f; }
QLabel#change { font-size: 22px; font-weight: bold; color: #15803d; }
QLabel#kpi { font-size: 24px; font-weight: bold; }
QLabel#kpiTitle { color: #5b6472; }
QFrame#card { background: white; border: 1px solid #e3e6eb; border-radius: 10px; }
QFrame#dueBox { background: #e3f3f1; border-radius: 10px; }
"""

RED, ORANGE, GREEN = QColor("#b91c1c"), QColor("#b45309"), QColor("#15803d")


def cents(value):
    """قيمة QDoubleSpinBox (مثل 12.5) -> 1250 هللة"""
    return round(value * 100)


def info(parent, text):
    QMessageBox.information(parent, "تم", text)


def error(parent, text):
    QMessageBox.warning(parent, "خطأ", text)


def make_table(headers, stretch_col=None):
    t = QTableWidget(0, len(headers))
    t.setHorizontalHeaderLabels(headers)
    t.setEditTriggers(QAbstractItemView.NoEditTriggers)
    t.setSelectionBehavior(QAbstractItemView.SelectRows)
    t.setSelectionMode(QAbstractItemView.SingleSelection)
    t.setAlternatingRowColors(True)
    t.verticalHeader().setVisible(False)
    h = t.horizontalHeader()
    h.setSectionResizeMode(QHeaderView.ResizeToContents)
    if stretch_col is not None:
        h.setSectionResizeMode(stretch_col, QHeaderView.Stretch)
    return t


def fill_table(table, rows, colors=None):
    """rows: قائمة صفوف؛ الخلية الأولى في كل صف تحمل المعرّف في UserRole."""
    table.setRowCount(0)
    for r, row in enumerate(rows):
        table.insertRow(r)
        for c, value in enumerate(row):
            item = QTableWidgetItem(str(value))
            if isinstance(value, (int, float)) or (isinstance(value, str) and value.replace(",", "").replace(".", "").replace("-", "").replace("%", "").isdigit()):
                item.setTextAlignment(Qt.AlignCenter)
            if colors and colors[r]:
                item.setForeground(colors[r])
            table.setItem(r, c, item)


def selected_id(table):
    row = table.currentRow()
    if row < 0:
        return None
    return table.item(row, 0).data(Qt.UserRole) or int(table.item(row, 0).text())


def card(title_text):
    """بطاقة مؤشر: (الإطار، label القيمة، label الوصف)"""
    frame = QFrame(objectName="card")
    lay = QVBoxLayout(frame)
    t = QLabel(title_text, objectName="kpiTitle")
    v = QLabel("0.00", objectName="kpi")
    s = QLabel("", objectName="kpiTitle")
    lay.addWidget(t)
    lay.addWidget(v)
    lay.addWidget(s)
    return frame, v, s


# ============================================================ نوافذ حوار

class ProductDialog(QDialog):
    def __init__(self, parent, product=None):
        super().__init__(parent)
        self.setWindowTitle("تعديل منتج" if product else "إضافة منتج")
        self.setMinimumWidth(380)
        form = QFormLayout(self)
        self.name = QLineEdit(product["name"] if product else "")
        self.barcode = QLineEdit((product["barcode"] or "") if product else "")
        self.barcode.setEnabled(product is None)
        self.price = QDoubleSpinBox(maximum=1_000_000, decimals=2)
        self.price.setValue(product["sale_price"] / 100 if product else 0)
        self.min_qty = QSpinBox(maximum=100_000)
        self.min_qty.setValue(product["min_qty"] if product else 5)
        form.addRow("اسم المنتج:", self.name)
        form.addRow("الباركود:", self.barcode)
        form.addRow("سعر البيع:", self.price)
        form.addRow("حد التنبيه بانخفاض المخزون:", self.min_qty)
        if product is None:
            form.addRow(QLabel("الكمية تُضاف عن طريق فاتورة شراء.", styleSheet="color:#5b6472"))
        buttons = QDialogButtonBox(QDialogButtonBox.Ok | QDialogButtonBox.Cancel)
        buttons.button(QDialogButtonBox.Ok).setText("حفظ")
        buttons.button(QDialogButtonBox.Cancel).setText("إلغاء")
        buttons.accepted.connect(self.accept)
        buttons.rejected.connect(self.reject)
        form.addRow(buttons)


class AdjustDialog(QDialog):
    def __init__(self, parent, product):
        super().__init__(parent)
        self.setWindowTitle(f"تسوية مخزون — {product['name']}")
        form = QFormLayout(self)
        form.addRow("الكمية الحالية:", QLabel(str(product["qty"])))
        self.change = QSpinBox(minimum=-product["qty"], maximum=100_000)
        self.change.setValue(-1 if product["qty"] else 1)
        self.note = QComboBox(editable=True)
        self.note.addItems(["تالف", "منتهي الصلاحية", "فقد / سرقة", "فرق جرد"])
        form.addRow("التغيير (سالب للخصم):", self.change)
        form.addRow("السبب:", self.note)
        buttons = QDialogButtonBox(QDialogButtonBox.Ok | QDialogButtonBox.Cancel)
        buttons.accepted.connect(self.accept)
        buttons.rejected.connect(self.reject)
        form.addRow(buttons)


class InvoiceDialog(QDialog):
    """عرض فاتورة بيع أو شراء."""

    def __init__(self, parent, conn, kind, invoice_id):
        super().__init__(parent)
        self.resize(560, 460)
        lay = QVBoxLayout(self)
        if kind == "sale":
            head, items = get_sale(conn, invoice_id)
            self.setWindowTitle(f"فاتورة بيع رقم {head['id']}")
            lay.addWidget(QLabel(f"<b>فاتورة بيع رقم {head['id']}</b><br>التاريخ: {head['date']}<br>"
                                 f"العميل: {head['customer'] or 'نقدي'}"))
            table = make_table(["المنتج", "الكمية", "السعر", "المجموع"], 0)
            fill_table(table, [(i["name"], i["qty"], money(i["unit_price"]), money(i["qty"] * i["unit_price"])) for i in items])
            footer = f"الإجمالي: <b>{money(head['total'])}</b> — المدفوع: {money(head['paid'])} — الباقي: {money(head['change'])}"
        else:
            head, items = get_purchase(conn, invoice_id)
            self.setWindowTitle(f"فاتورة شراء رقم {head['id']}")
            lay.addWidget(QLabel(f"<b>فاتورة شراء رقم {head['id']}</b><br>التاريخ: {head['date']}<br>المورد: {head['supplier']}"))
            table = make_table(["المنتج", "الكمية", "سعر الوحدة", "المجموع"], 0)
            fill_table(table, [(i["name"], i["qty"], money(i["unit_cost"]), money(i["qty"] * i["unit_cost"])) for i in items])
            footer = f"الإجمالي: <b>{money(head['total'])}</b>"
        lay.addWidget(table)
        lay.addWidget(QLabel(footer))
        close = QPushButton("إغلاق", objectName="primary")
        close.clicked.connect(self.accept)
        lay.addWidget(close, alignment=Qt.AlignLeft)


class MovementsDialog(QDialog):
    def __init__(self, parent, conn, product):
        super().__init__(parent)
        self.setWindowTitle(f"حركات المنتج — {product['name']}")
        self.resize(620, 420)
        lay = QVBoxLayout(self)
        kinds = {"purchase": "شراء", "sale": "بيع", "adjust": "تسوية"}
        table = make_table(["التاريخ", "النوع", "الكمية", "رقم الفاتورة", "ملاحظة"], 4)
        rows = movements(conn, product["id"], limit=200)
        fill_table(table, [(m["date"], kinds[m["kind"]], f"{m['change']:+d}", m["ref_id"] or "—", m["note"] or "") for m in rows],
                   [GREEN if m["change"] > 0 else RED for m in rows])
        lay.addWidget(table)


# ============================================================ تبويب البيع

class SaleTab(QWidget):
    def __init__(self, win):
        super().__init__()
        self.win, self.conn = win, win.conn
        self.cart = {}  # product_id -> qty

        left = QVBoxLayout()
        self.scan = QLineEdit(objectName="scan", placeholderText="امسح الباركود أو اكتب رقم/اسم المنتج ثم Enter   (F2)")
        self.scan.returnPressed.connect(self.add_from_input)
        self.qty = QSpinBox(minimum=1, maximum=10_000)
        self.qty.setPrefix("الكمية: ")
        row = QHBoxLayout()
        row.addWidget(self.scan, 1)
        row.addWidget(self.qty)
        add = QPushButton("إضافة")
        add.clicked.connect(self.add_from_input)
        row.addWidget(add)
        left.addLayout(row)
        self.message = QLabel(" ")
        left.addWidget(self.message)

        self.table = make_table(["#", "المنتج", "الكمية", "السعر", "المجموع"], 1)
        left.addWidget(self.table, 1)
        actions = QHBoxLayout()
        for text, slot in [("+1", lambda: self.change_qty(1)), ("−1", lambda: self.change_qty(-1)),
                           ("حذف السطر  (Del)", self.remove_line), ("تفريغ السلة", self.clear)]:
            b = QPushButton(text, objectName="danger" if "حذف" in text or "تفريغ" in text else "")
            b.clicked.connect(slot)
            actions.addWidget(b)
        actions.addStretch()
        left.addLayout(actions)

        right = QVBoxLayout()
        due = QFrame(objectName="dueBox")
        dl = QVBoxLayout(due)
        dl.addWidget(QLabel("المطلوب"))
        self.total = QLabel("0.00", objectName="total")
        dl.addWidget(self.total)
        self.lines_count = QLabel("0 صنف")
        dl.addWidget(self.lines_count)
        right.addWidget(due)

        form = QFormLayout()
        self.customer = QLineEdit(placeholderText="اختياري")
        self.paid = QDoubleSpinBox(maximum=10_000_000, decimals=2)
        self.paid.valueChanged.connect(self.update_change)
        form.addRow("العميل:", self.customer)
        form.addRow("المدفوع:", self.paid)
        right.addLayout(form)
        quick = QHBoxLayout()
        for label, value in [("بالضبط", None), ("50", 50), ("100", 100), ("200", 200)]:
            b = QPushButton(label)
            b.clicked.connect(lambda _, v=value: self.paid.setValue(v if v else self.cart_total() / 100))
            quick.addWidget(b)
        right.addLayout(quick)
        right.addWidget(QLabel("الباقي:"))
        self.change = QLabel("0.00", objectName="change")
        right.addWidget(self.change)
        self.pay_btn = QPushButton("إتمام البيع  (F9)", objectName="primary")
        self.pay_btn.setMinimumHeight(56)
        self.pay_btn.clicked.connect(self.checkout)
        right.addWidget(self.pay_btn)
        right.addStretch()

        lay = QHBoxLayout(self)
        lay.addLayout(left, 3)
        side = QWidget()
        side.setLayout(right)
        side.setMinimumWidth(300)
        lay.addWidget(side, 1)

        QShortcut(QKeySequence("F2"), self, activated=self.scan.setFocus)
        QShortcut(QKeySequence("F9"), self, activated=self.checkout)
        QShortcut(QKeySequence(Qt.Key_Delete), self.table, activated=self.remove_line)
        self.refresh()

    # ---- منطق السلة
    def refresh_completer(self):
        names = [p["name"] for p in search_products(self.conn)]
        completer = QCompleter(names, self)
        completer.setCaseSensitivity(Qt.CaseInsensitive)
        completer.setFilterMode(Qt.MatchContains)
        completer.activated.connect(lambda _: QTimer.singleShot(0, self.add_from_input))
        self.scan.setCompleter(completer)

    def refresh(self):
        self.refresh_completer()
        self.render()

    def cart_total(self):
        return sale_total(self.conn, self.cart.items()) if self.cart else 0

    def say(self, text, color):
        self.message.setText(text)
        self.message.setStyleSheet(f"color:{color.name()}; font-weight:bold;")
        if color == RED:
            QApplication.beep()
            self.scan.selectAll()   # المسح التالي يستبدل الإدخال الخاطئ بدل أن يُلحق به

    def add_from_input(self):
        key = self.scan.text().strip()
        if not key:
            return
        product = find_product(self.conn, key)
        if product is None:
            matches = search_products(self.conn, key)
            exact = [p for p in matches if p["name"] == key]
            product = exact[0] if exact else (matches[0] if len(matches) == 1 else None)
            if product is None:
                self.say(f"✗ لم يتم العثور على «{key}»" if not matches else f"عدة نتائج لـ «{key}» — اختر من القائمة", RED)
                return
        qty = self.qty.value()
        available = product["qty"] - self.cart.get(product["id"], 0)
        if qty > available:
            self.say(f"✗ الكمية غير كافية من «{product['name']}» — المتوفر {available}", RED)
            return
        self.cart[product["id"]] = self.cart.get(product["id"], 0) + qty
        self.scan.clear()
        self.qty.setValue(1)
        self.say(f"✓ {product['name']} × {qty}", GREEN)
        self.render(select=product["id"])

    def render(self, select=None):
        rows, ids = [], list(self.cart)
        for i, pid in enumerate(ids, 1):
            p = get_product(self.conn, pid)
            q = self.cart[pid]
            rows.append([i, p["name"], q, money(p["sale_price"]), money(p["sale_price"] * q)])
        fill_table(self.table, rows)
        for r, pid in enumerate(ids):
            self.table.item(r, 0).setData(Qt.UserRole, pid)
            if pid == select:
                self.table.selectRow(r)
        total = self.cart_total()
        self.total.setText(money(total))
        self.lines_count.setText(f"{len(self.cart)} صنف")
        self.pay_btn.setEnabled(bool(self.cart))
        if self.paid.value() * 100 < total:
            self.paid.setValue(total / 100)
        self.update_change()

    def update_change(self):
        diff = cents(self.paid.value()) - self.cart_total()
        self.change.setText(money(diff) if diff >= 0 else f"ناقص {money(-diff)}")
        self.change.setStyleSheet("color:#15803d" if diff >= 0 else "color:#b91c1c")

    def change_qty(self, delta):
        pid = selected_id(self.table)
        if pid is None:
            return
        new = self.cart[pid] + delta
        if new <= 0:
            del self.cart[pid]
        elif new > get_product(self.conn, pid)["qty"]:
            self.say("✗ لا توجد كمية إضافية في المخزن", RED)
            return
        else:
            self.cart[pid] = new
        self.render(select=pid)

    def remove_line(self):
        pid = selected_id(self.table)
        if pid is not None:
            del self.cart[pid]
            self.render()

    def clear(self):
        if self.cart and QMessageBox.question(self, "تأكيد", "تفريغ السلة؟") == QMessageBox.Yes:
            self.cart.clear()
            self.render()

    def checkout(self):
        if not self.cart:
            return
        try:
            sale_id, change = make_sale(self.conn, list(self.cart.items()), cents(self.paid.value()), self.customer.text().strip())
        except StockError as e:
            error(self, str(e))
            return
        self.cart.clear()
        self.customer.clear()
        self.paid.setValue(0)
        self.render()
        self.say(f"✓ تم حفظ فاتورة البيع رقم {sale_id} — الباقي {money(change)}", GREEN)
        self.win.data_changed()
        InvoiceDialog(self, self.conn, "sale", sale_id).exec_()
        self.scan.setFocus()


# ============================================================ تبويب الشراء

class PurchaseTab(QWidget):
    def __init__(self, win):
        super().__init__()
        self.win, self.conn = win, win.conn
        self.lines = []  # (product_id, qty, unit_cost)
        lay = QVBoxLayout(self)

        top = QHBoxLayout()
        self.supplier = QComboBox(editable=True)
        self.supplier.lineEdit().setPlaceholderText("اسم المورد")
        top.addWidget(QLabel("المورد:"))
        top.addWidget(self.supplier, 1)
        lay.addLayout(top)

        box = QGroupBox("إضافة منتج للفاتورة")
        g = QHBoxLayout(box)
        self.product = QComboBox(editable=True)
        self.product.setInsertPolicy(QComboBox.NoInsert)
        self.product.completer().setFilterMode(Qt.MatchContains)
        self.product.currentIndexChanged.connect(self.product_changed)
        self.qty = QSpinBox(minimum=1, maximum=1_000_000)
        self.cost = QDoubleSpinBox(maximum=1_000_000, decimals=2)
        add = QPushButton("إضافة")
        add.clicked.connect(self.add_line)
        g.addWidget(QLabel("المنتج:"))
        g.addWidget(self.product, 2)
        g.addWidget(QLabel("الكمية:"))
        g.addWidget(self.qty)
        g.addWidget(QLabel("سعر شراء الوحدة:"))
        g.addWidget(self.cost)
        g.addWidget(add)
        lay.addWidget(box)

        self.table = make_table(["#", "المنتج", "الكمية", "سعر الوحدة", "المجموع"], 1)
        lay.addWidget(self.table, 1)
        bottom = QHBoxLayout()
        rm = QPushButton("حذف السطر", objectName="danger")
        rm.clicked.connect(self.remove_line)
        bottom.addWidget(rm)
        bottom.addStretch()
        self.total = QLabel("الإجمالي: 0.00", styleSheet="font-size:20px; font-weight:bold;")
        bottom.addWidget(self.total)
        save = QPushButton("حفظ فاتورة الشراء", objectName="primary")
        save.clicked.connect(self.save)
        bottom.addWidget(save)
        lay.addLayout(bottom)
        self.refresh()

    def refresh(self):
        current = self.product.currentData()
        self.product.blockSignals(True)
        self.product.clear()
        for p in search_products(self.conn):
            self.product.addItem(f"{p['name']}  ({p['barcode'] or p['id']})", p["id"])
        if current is not None and self.product.findData(current) >= 0:
            self.product.setCurrentIndex(self.product.findData(current))
        self.product.blockSignals(False)
        self.product_changed()
        suppliers = [r[0] for r in self.conn.execute("SELECT DISTINCT supplier FROM purchases ORDER BY supplier")]
        text = self.supplier.currentText()
        self.supplier.clear()
        self.supplier.addItems(suppliers)
        self.supplier.setEditText(text)

    def product_changed(self):
        pid = self.product.currentData()
        if pid is not None:
            self.cost.setValue(get_product(self.conn, pid)["avg_cost"] / 100)

    def add_line(self):
        pid = self.product.currentData()
        if pid is None:
            return
        p = get_product(self.conn, pid)
        cost = cents(self.cost.value())
        if cost > p["sale_price"] and QMessageBox.question(
                self, "تنبيه", f"سعر الشراء أعلى من سعر البيع ({money(p['sale_price'])}). متابعة؟") != QMessageBox.Yes:
            return
        self.lines.append((pid, self.qty.value(), cost))
        self.qty.setValue(1)
        self.render()

    def render(self):
        rows = [(i, get_product(self.conn, pid)["name"], q, money(c), money(q * c)) for i, (pid, q, c) in enumerate(self.lines, 1)]
        fill_table(self.table, rows)
        self.total.setText(f"الإجمالي: {money(sum(q * c for _, q, c in self.lines))}")

    def remove_line(self):
        row = self.table.currentRow()
        if row >= 0:
            del self.lines[row]
            self.render()

    def save(self):
        try:
            purchase_id = make_purchase(self.conn, self.supplier.currentText(), self.lines)
        except StockError as e:
            error(self, str(e))
            return
        self.lines.clear()
        self.render()
        self.win.data_changed()
        InvoiceDialog(self, self.conn, "purchase", purchase_id).exec_()


# ============================================================ تبويب المخزون

class InventoryTab(QWidget):
    def __init__(self, win):
        super().__init__()
        self.win, self.conn = win, win.conn
        lay = QVBoxLayout(self)

        cards = QHBoxLayout()
        f1, self.v_cost, _ = card("قيمة المخزون بالتكلفة")
        f2, self.v_retail, self.s_retail = card("قيمة المخزون بسعر البيع")
        f3, self.v_low, self.s_low = card("منتجات منخفضة / نافدة")
        for f in (f1, f2, f3):
            cards.addWidget(f)
        lay.addLayout(cards)

        bar = QHBoxLayout()
        self.search = QLineEdit(placeholderText="بحث بالاسم أو الباركود…")
        self.search.textChanged.connect(self.refresh)
        bar.addWidget(self.search, 1)
        self.only_low = QPushButton("المنخفضة فقط", checkable=True)
        self.only_low.toggled.connect(self.refresh)
        bar.addWidget(self.only_low)
        for text, slot, name in [("إضافة منتج", self.add, "primary"), ("تعديل", self.edit, ""),
                                 ("تسوية مخزون", self.adjust, ""), ("الحركات", self.show_movements, ""),
                                 ("حذف", self.delete, "danger")]:
            b = QPushButton(text, objectName=name)
            b.clicked.connect(slot)
            bar.addWidget(b)
        lay.addLayout(bar)

        self.table = make_table(["الرقم", "الباركود", "الاسم", "سعر البيع", "متوسط التكلفة", "الهامش", "الكمية", "حد التنبيه", "الحالة"], 2)
        self.table.doubleClicked.connect(self.edit)
        lay.addWidget(self.table, 1)
        self.refresh()

    def refresh(self):
        products = low_stock(self.conn) if self.only_low.isChecked() else search_products(self.conn, self.search.text())
        if self.only_low.isChecked() and self.search.text():
            products = [p for p in products if self.search.text() in p["name"]]
        rows, colors = [], []
        for p in products:
            margin = f"{(p['sale_price'] - p['avg_cost']) / p['sale_price'] * 100:.1f}%" if p["sale_price"] and p["avg_cost"] else "—"
            status = "نفد" if p["qty"] == 0 else ("منخفض" if p["qty"] <= p["min_qty"] else "جيد")
            rows.append([p["id"], p["barcode"] or "—", p["name"], money(p["sale_price"]), money(p["avg_cost"]), margin, p["qty"], p["min_qty"], status])
            colors.append(RED if p["qty"] == 0 else ORANGE if p["qty"] <= p["min_qty"] else None)
        fill_table(self.table, rows, colors)
        cost, retail = stock_value(self.conn)
        self.v_cost.setText(money(cost))
        self.v_retail.setText(money(retail))
        self.s_retail.setText(f"ربح متوقع: {money(retail - cost)}")
        low = low_stock(self.conn)
        self.v_low.setText(str(len(low)))
        self.v_low.setStyleSheet("color:#b45309" if low else "color:#15803d")
        self.s_low.setText("، ".join(p["name"] for p in low[:4]))

    def current(self):
        pid = selected_id(self.table)
        if pid is None:
            error(self, "اختر منتجاً من الجدول أولاً")
            return None
        return get_product(self.conn, pid)

    def add(self):
        d = ProductDialog(self)
        if d.exec_():
            try:
                add_product(self.conn, d.barcode.text(), d.name.text(), cents(d.price.value()), d.min_qty.value())
                self.win.data_changed()
            except StockError as e:
                error(self, str(e))

    def edit(self):
        p = self.current()
        if p is None:
            return
        d = ProductDialog(self, p)
        if d.exec_():
            update_product(self.conn, p["id"], d.name.text().strip(), cents(d.price.value()), d.min_qty.value())
            self.win.data_changed()

    def adjust(self):
        p = self.current()
        if p is None:
            return
        d = AdjustDialog(self, p)
        if d.exec_():
            try:
                adjust_stock(self.conn, p["id"], d.change.value(), d.note.currentText())
                self.win.data_changed()
            except StockError as e:
                error(self, str(e))

    def show_movements(self):
        p = self.current()
        if p:
            MovementsDialog(self, self.conn, p).exec_()

    def delete(self):
        p = self.current()
        if p and QMessageBox.question(self, "تأكيد", f"حذف «{p['name']}»؟") == QMessageBox.Yes:
            result = delete_product(self.conn, p["id"])
            info(self, "تم الحذف" if result == "deleted" else "للمنتج حركات سابقة، لذلك تم تعطيله بدل حذفه")
            self.win.data_changed()


# ============================================================ تبويب الفواتير

class InvoicesTab(QWidget):
    def __init__(self, win):
        super().__init__()
        self.win, self.conn = win, win.conn
        lay = QHBoxLayout(self)
        g1, g2 = QGroupBox("فواتير البيع (نقرتان للعرض)"), QGroupBox("فواتير الشراء (نقرتان للعرض)")
        self.sales = make_table(["الرقم", "التاريخ", "العميل", "الإجمالي"], 2)
        self.purchases = make_table(["الرقم", "التاريخ", "المورد", "الإجمالي"], 2)
        self.sales.doubleClicked.connect(lambda: self.open("sale", self.sales))
        self.purchases.doubleClicked.connect(lambda: self.open("purchase", self.purchases))
        QVBoxLayout(g1).addWidget(self.sales)
        QVBoxLayout(g2).addWidget(self.purchases)
        lay.addWidget(g1)
        lay.addWidget(g2)
        self.refresh()

    def refresh(self):
        fill_table(self.sales, [(s["id"], s["date"], s["customer"] or "نقدي", money(s["total"])) for s in list_sales(self.conn, 500)])
        fill_table(self.purchases, [(p["id"], p["date"], p["supplier"], money(p["total"])) for p in list_purchases(self.conn, 500)])

    def open(self, kind, table):
        invoice_id = selected_id(table)
        if invoice_id:
            InvoiceDialog(self, self.conn, kind, invoice_id).exec_()


# ============================================================ تبويب التقارير

class ReportsTab(QWidget):
    def __init__(self, win):
        super().__init__()
        self.win, self.conn = win, win.conn
        lay = QVBoxLayout(self)

        bar = QHBoxLayout()
        today = QDate.currentDate()
        self.d_from = QDateEdit(QDate(today.year(), today.month(), 1), calendarPopup=True, displayFormat="yyyy-MM-dd")
        self.d_to = QDateEdit(today, calendarPopup=True, displayFormat="yyyy-MM-dd")
        for w in (self.d_from, self.d_to):
            w.setLayoutDirection(Qt.LeftToRight)   # يبقى التاريخ 2026-11-28 وليس معكوساً
            w.dateChanged.connect(self.refresh)
        bar.addWidget(QLabel("من:"))
        bar.addWidget(self.d_from)
        bar.addWidget(QLabel("إلى:"))
        bar.addWidget(self.d_to)
        for text, days in [("اليوم", 0), ("آخر 7 أيام", 6), ("هذا الشهر", None)]:
            b = QPushButton(text)
            b.clicked.connect(lambda _, d=days: self.preset(d))
            bar.addWidget(b)
        bar.addStretch()
        lay.addLayout(bar)

        grid = QGridLayout()
        self.cards = {}
        for i, (key, label) in enumerate([("sales", "إجمالي المبيعات"), ("cost", "تكلفة البضاعة المباعة"),
                                          ("profit", "إجمالي الربح"), ("purchases", "المشتريات في الفترة")]):
            frame, value, sub = card(label)
            self.cards[key] = (value, sub)
            grid.addWidget(frame, 0, i)
        lay.addLayout(grid)

        lay.addWidget(QLabel("<b>المنتجات الأعلى ربحاً</b>"))
        self.top = make_table(["المنتج", "الكمية المباعة", "المبيعات", "الربح"], 0)
        lay.addWidget(self.top, 1)
        self.refresh()

    def preset(self, days):
        today = QDate.currentDate()
        self.d_to.setDate(today)
        self.d_from.setDate(QDate(today.year(), today.month(), 1) if days is None else today.addDays(-days))

    def refresh(self):
        r = profit_report(self.conn, self.d_from.date().toString("yyyy-MM-dd"), self.d_to.date().toString("yyyy-MM-dd"))
        self.cards["sales"][0].setText(money(r["sales"]))
        self.cards["sales"][1].setText(f"{r['invoices']} فاتورة")
        self.cards["cost"][0].setText(money(r["cost"]))
        self.cards["profit"][0].setText(money(r["profit"]))
        self.cards["profit"][0].setStyleSheet("color:#15803d" if r["profit"] >= 0 else "color:#b91c1c")
        self.cards["profit"][1].setText(f"هامش الربح {r['margin']:.1f}%")
        self.cards["purchases"][0].setText(money(r["purchases"]))
        fill_table(self.top, [(t["name"], t["qty"], money(t["sales"]), money(t["profit"])) for t in r["top"]])


# ============================================================ النافذة الرئيسية

class MainWindow(QMainWindow):
    def __init__(self, conn):
        super().__init__()
        self.conn = conn
        self.setWindowTitle("نظام المتجر — بيع، شراء، مخزون")
        self.resize(1200, 760)

        self.tabs = QTabWidget()
        self.sale = SaleTab(self)
        self.purchase = PurchaseTab(self)
        self.inventory = InventoryTab(self)
        self.invoices = InvoicesTab(self)
        self.reports = ReportsTab(self)
        for widget, title in [(self.sale, "🛒  البيع"), (self.purchase, "🚚  الشراء"), (self.inventory, "📦  المخزون"),
                              (self.invoices, "🧾  الفواتير"), (self.reports, "📊  التقارير")]:
            self.tabs.addTab(widget, title)
        self.tabs.currentChanged.connect(lambda _: self.data_changed())
        self.setCentralWidget(self.tabs)

        menu = self.menuBar().addMenu("ملف")
        demo = QAction("إضافة بيانات تجريبية", self)
        demo.triggered.connect(self.load_demo)
        menu.addAction(demo)
        menu.addSeparator()
        quit_action = QAction("خروج", self, shortcut=QKeySequence("Ctrl+Q"))
        quit_action.triggered.connect(self.close)
        menu.addAction(quit_action)
        self.data_changed()
        self.sale.scan.setFocus()

    def data_changed(self):
        """تحديث كل التبويبات بعد أي عملية حفظ."""
        for tab in (self.sale, self.purchase, self.inventory, self.invoices, self.reports):
            tab.refresh()
        low = low_stock(self.conn)
        self.statusBar().showMessage(
            f"⚠ {len(low)} منتج منخفض المخزون: " + "، ".join(p["name"] for p in low[:5]) if low else "✓ المخزون جيد")

    def load_demo(self):
        if database.seed_demo_data(self.conn):
            info(self, "تمت إضافة بيانات تجريبية")
            self.data_changed()
        else:
            info(self, "القاعدة تحتوي على منتجات بالفعل — لم تتم إضافة بيانات تجريبية")

    def closeEvent(self, event):
        self.conn.close()
        event.accept()


def main():
    conn = database.connect()
    if "--demo" in sys.argv:
        database.seed_demo_data(conn)
    app = QApplication(sys.argv)
    app.setLayoutDirection(Qt.RightToLeft)       # واجهة عربية من اليمين لليسار
    app.setFont(QFont("Segoe UI", 10))
    app.setStyleSheet(STYLE)
    window = MainWindow(conn)
    window.show()
    sys.exit(app.exec_())


if __name__ == "__main__":
    main()
