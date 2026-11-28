"""
main.py — واجهة المتجر (قوائم في الطرفية).

التشغيل:
    python main.py            # تشغيل عادي (ينشئ store.db بجانب الملفات)
    python main.py --demo     # مع بيانات تجريبية إذا كانت القاعدة فارغة

لا يحتاج أي مكتبات خارجية — فقط Python 3.8 أو أحدث.
"""

import sys
from datetime import date

import database
from database import money, to_cents
from inventory import (StockError, add_product, adjust_stock, delete_product, find_product, get_product,
                       low_stock, movements, search_products, stock_value, update_product)
from operations import (get_purchase, get_sale, list_purchases, list_sales, make_purchase, make_sale,
                        profit_report, sale_total)

# دعم العربية في طرفية ويندوز
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stdin.reconfigure(encoding="utf-8")


# ============================================================ أدوات الإدخال والعرض

def ask(prompt, default=None):
    suffix = f" [{default}]" if default not in (None, "") else ""
    value = input(f"{prompt}{suffix}: ").strip()
    return value if value else ("" if default is None else str(default))


def ask_int(prompt, default=None, minimum=None):
    while True:
        value = ask(prompt, default)
        try:
            number = int(value)
            if minimum is not None and number < minimum:
                print(f"  ⚠ يجب أن يكون الرقم {minimum} أو أكثر")
                continue
            return number
        except ValueError:
            print("  ⚠ أدخل رقماً صحيحاً")


def ask_money(prompt, default=None):
    while True:
        value = ask(prompt, default)
        try:
            return to_cents(value)
        except ValueError:
            print("  ⚠ أدخل مبلغاً صحيحاً مثل 12.50")


def confirm(prompt):
    return ask(f"{prompt} (ن/ل)", "ن").lower() in ("ن", "نعم", "y", "yes")


def table(headers, rows):
    """طباعة جدول بسيط بأعمدة متساوية."""
    rows = [[str(c) for c in r] for r in rows]
    widths = [max(len(h), *(len(r[i]) for r in rows)) if rows else len(h) for i, h in enumerate(headers)]
    line = "  ".join(h.ljust(w) for h, w in zip(headers, widths))
    print(line)
    print("─" * len(line))
    for r in rows:
        print("  ".join(c.ljust(w) for c, w in zip(r, widths)))
    if not rows:
        print("(لا توجد بيانات)")


def title(text):
    print("\n" + "═" * 50)
    print(f"  {text}")
    print("═" * 50)


def pick_product(conn, prompt="الباركود أو رقم المنتج أو جزء من الاسم"):
    """يُرجع صف المنتج أو None إذا ترك المستخدم الإدخال فارغاً."""
    while True:
        key = ask(prompt)
        if not key:
            return None
        product = find_product(conn, key)
        if product:
            return product
        matches = search_products(conn, key)
        if len(matches) == 1:
            return matches[0]
        if not matches:
            print("  ✗ لم يتم العثور على المنتج")
            continue
        table(["الرقم", "الاسم", "السعر", "الكمية"], [(p["id"], p["name"], money(p["sale_price"]), p["qty"]) for p in matches])
        print("  ↑ عدة نتائج — أدخل رقم المنتج")


def products_table(products, show_cost=True):
    headers = ["الرقم", "الباركود", "الاسم", "سعر البيع"] + (["التكلفة", "الهامش"] if show_cost else []) + ["الكمية", "الحالة"]
    rows = []
    for p in products:
        margin = f"{(p['sale_price'] - p['avg_cost']) / p['sale_price'] * 100:.1f}%" if p["sale_price"] and p["avg_cost"] else "—"
        status = "نفد ✗" if p["qty"] == 0 else ("منخفض ⚠" if p["qty"] <= p["min_qty"] else "جيد")
        rows.append([p["id"], p["barcode"] or "—", p["name"], money(p["sale_price"])]
                    + ([money(p["avg_cost"]), margin] if show_cost else []) + [p["qty"], status])
    table(headers, rows)


# ============================================================ البيع

def sale_screen(conn):
    title("فاتورة بيع جديدة")
    print("امسح الباركود أو اكتب رقم/اسم المنتج. اترك الإدخال فارغاً لإنهاء الفاتورة.")
    cart = {}  # product_id -> qty
    while True:
        product = pick_product(conn)
        if product is None:
            break
        in_cart = cart.get(product["id"], 0)
        available = product["qty"] - in_cart
        if available <= 0:
            print(f"  ✗ «{product['name']}» غير متوفر في المخزن")
            continue
        qty = ask_int(f"  الكمية من «{product['name']}» (المتوفر {available})", 1, minimum=1)
        if qty > available:
            print(f"  ✗ المتوفر {available} فقط")
            continue
        cart[product["id"]] = in_cart + qty
        print(f"  ✓ أُضيف — إجمالي السلة: {money(sale_total(conn, cart.items()))}")

    if not cart:
        print("تم إلغاء الفاتورة.")
        return
    total = sale_total(conn, cart.items())
    print_cart(conn, cart)
    print(f"\nالإجمالي: {money(total)}")
    customer = ask("اسم العميل (اختياري)")
    while True:
        paid = ask_money("المبلغ المدفوع", money(total).replace(",", ""))
        if paid >= total:
            break
        print(f"  ⚠ المبلغ أقل من الإجمالي {money(total)}")
    if not confirm("تأكيد البيع؟"):
        print("تم إلغاء الفاتورة.")
        return
    try:
        sale_id, change = make_sale(conn, list(cart.items()), paid, customer)
    except StockError as e:
        print(f"✗ {e}")
        return
    print_sale(conn, sale_id)
    if change:
        print(f"\n>>> الباقي للعميل: {money(change)} <<<")


def print_cart(conn, cart):
    rows = []
    for pid, qty in cart.items():
        p = get_product(conn, pid)
        rows.append([p["name"], qty, money(p["sale_price"]), money(p["sale_price"] * qty)])
    table(["المنتج", "الكمية", "السعر", "المجموع"], rows)


def print_sale(conn, sale_id):
    head, items = get_sale(conn, sale_id)
    title(f"فاتورة بيع رقم {head['id']}")
    print(f"التاريخ: {head['date']}    العميل: {head['customer'] or 'نقدي'}")
    table(["المنتج", "الكمية", "السعر", "المجموع"],
          [(i["name"], i["qty"], money(i["unit_price"]), money(i["qty"] * i["unit_price"])) for i in items])
    print(f"الإجمالي: {money(head['total'])}   المدفوع: {money(head['paid'])}   الباقي: {money(head['change'])}")


# ============================================================ الشراء

def purchase_screen(conn):
    title("فاتورة شراء جديدة (توريد بضاعة)")
    supplier = ask("اسم المورد")
    if not supplier:
        print("تم الإلغاء.")
        return
    lines = []
    print("أدخل المنتجات المشتراة. اترك الإدخال فارغاً للإنهاء.")
    while True:
        product = pick_product(conn)
        if product is None:
            break
        qty = ask_int(f"  الكمية من «{product['name']}»", minimum=1)
        default_cost = money(product["avg_cost"]).replace(",", "") if product["avg_cost"] else None
        cost = ask_money("  سعر شراء الوحدة", default_cost)
        if cost > product["sale_price"]:
            print(f"  ⚠ تنبيه: سعر الشراء أعلى من سعر البيع ({money(product['sale_price'])})")
        lines.append((product["id"], qty, cost))
        print(f"  ✓ أُضيف — إجمالي الفاتورة: {money(sum(q * c for _, q, c in lines))}")
    if not lines:
        print("تم الإلغاء.")
        return
    if not confirm(f"حفظ فاتورة الشراء بقيمة {money(sum(q * c for _, q, c in lines))}؟"):
        return
    try:
        purchase_id = make_purchase(conn, supplier, lines)
    except StockError as e:
        print(f"✗ {e}")
        return
    print_purchase(conn, purchase_id)


def print_purchase(conn, purchase_id):
    head, items = get_purchase(conn, purchase_id)
    title(f"فاتورة شراء رقم {head['id']}")
    print(f"التاريخ: {head['date']}    المورد: {head['supplier']}")
    table(["المنتج", "الكمية", "سعر الوحدة", "المجموع"],
          [(i["name"], i["qty"], money(i["unit_cost"]), money(i["qty"] * i["unit_cost"])) for i in items])
    print(f"الإجمالي: {money(head['total'])}")


# ============================================================ المخزون

def inventory_menu(conn):
    while True:
        title("المخزون والمنتجات")
        print("1. عرض كل المنتجات")
        print("2. بحث عن منتج")
        print("3. إضافة منتج")
        print("4. تعديل منتج")
        print("5. حذف منتج")
        print("6. تسوية مخزون (تالف / فقد / فرق جرد)")
        print("7. المنتجات منخفضة المخزون")
        print("8. حركات منتج")
        print("9. قيمة المخزون")
        print("0. رجوع")
        choice = ask("اختر")
        try:
            if choice == "1":
                products_table(search_products(conn))
            elif choice == "2":
                products_table(search_products(conn, ask("كلمة البحث")))
            elif choice == "3":
                name = ask("اسم المنتج")
                barcode = ask("الباركود (اختياري)")
                price = ask_money("سعر البيع")
                min_qty = ask_int("حد التنبيه بانخفاض المخزون", 5, minimum=0)
                pid = add_product(conn, barcode, name, price, min_qty)
                print(f"✓ تمت إضافة المنتج برقم {pid} — أضف الكمية عن طريق فاتورة شراء")
            elif choice == "4":
                p = pick_product(conn)
                if p:
                    name = ask("الاسم", p["name"])
                    price = ask_money("سعر البيع", money(p["sale_price"]).replace(",", ""))
                    min_qty = ask_int("حد التنبيه", p["min_qty"], minimum=0)
                    update_product(conn, p["id"], name, price, min_qty)
                    print("✓ تم التعديل")
            elif choice == "5":
                p = pick_product(conn)
                if p and confirm(f"حذف «{p['name']}»؟"):
                    result = delete_product(conn, p["id"])
                    print("✓ تم الحذف" if result == "deleted" else "✓ للمنتج حركات سابقة، لذلك تم تعطيله بدل حذفه")
            elif choice == "6":
                p = pick_product(conn)
                if p:
                    print(f"الكمية الحالية: {p['qty']}")
                    change = ask_int("التغيير (سالب للخصم مثل -3، موجب للإضافة)")
                    note = ask("السبب", "تالف")
                    adjust_stock(conn, p["id"], change, note)
                    print(f"✓ الكمية الجديدة: {get_product(conn, p['id'])['qty']}")
            elif choice == "7":
                products_table(low_stock(conn))
            elif choice == "8":
                p = pick_product(conn)
                if p:
                    kinds = {"purchase": "شراء", "sale": "بيع", "adjust": "تسوية"}
                    table(["التاريخ", "النوع", "الكمية", "الفاتورة", "ملاحظة"],
                          [(m["date"], kinds[m["kind"]], f"{m['change']:+d}", m["ref_id"] or "—", m["note"] or "")
                           for m in movements(conn, p["id"])])
            elif choice == "9":
                cost, retail = stock_value(conn)
                print(f"قيمة المخزون بالتكلفة:     {money(cost)}")
                print(f"قيمة المخزون بسعر البيع:  {money(retail)}")
                print(f"الربح المتوقع عند بيعه:    {money(retail - cost)}")
            elif choice == "0":
                return
        except StockError as e:
            print(f"✗ {e}")


# ============================================================ الفواتير والتقارير

def invoices_menu(conn):
    while True:
        title("الفواتير")
        print("1. آخر فواتير البيع")
        print("2. عرض فاتورة بيع")
        print("3. آخر فواتير الشراء")
        print("4. عرض فاتورة شراء")
        print("0. رجوع")
        choice = ask("اختر")
        try:
            if choice == "1":
                table(["الرقم", "التاريخ", "العميل", "الإجمالي"],
                      [(s["id"], s["date"], s["customer"] or "نقدي", money(s["total"])) for s in list_sales(conn)])
            elif choice == "2":
                print_sale(conn, ask_int("رقم الفاتورة"))
            elif choice == "3":
                table(["الرقم", "التاريخ", "المورد", "الإجمالي"],
                      [(p["id"], p["date"], p["supplier"], money(p["total"])) for p in list_purchases(conn)])
            elif choice == "4":
                print_purchase(conn, ask_int("رقم الفاتورة"))
            elif choice == "0":
                return
        except StockError as e:
            print(f"✗ {e}")


def reports_menu(conn):
    today = date.today().isoformat()
    while True:
        title("تقارير الأرباح")
        print("1. اليوم")
        print("2. هذا الشهر")
        print("3. فترة مخصصة")
        print("0. رجوع")
        choice = ask("اختر")
        if choice == "1":
            show_report(conn, today, today)
        elif choice == "2":
            show_report(conn, today[:8] + "01", today)
        elif choice == "3":
            show_report(conn, ask("من تاريخ (YYYY-MM-DD)", today[:8] + "01"), ask("إلى تاريخ (YYYY-MM-DD)", today))
        elif choice == "0":
            return


def show_report(conn, date_from, date_to):
    r = profit_report(conn, date_from, date_to)
    title(f"تقرير الأرباح من {date_from} إلى {date_to}")
    print(f"عدد فواتير البيع:            {r['invoices']}")
    print(f"إجمالي المبيعات:             {money(r['sales'])}")
    print(f"تكلفة البضاعة المباعة:        {money(r['cost'])}")
    print(f"إجمالي الربح:                {money(r['profit'])}   (هامش {r['margin']:.1f}%)")
    print(f"إجمالي المشتريات في الفترة:   {money(r['purchases'])}")
    print("\nالمنتجات الأعلى ربحاً:")
    table(["المنتج", "الكمية", "المبيعات", "الربح"],
          [(t["name"], t["qty"], money(t["sales"]), money(t["profit"])) for t in r["top"]])


# ============================================================ القائمة الرئيسية

def main():
    conn = database.connect()
    if "--demo" in sys.argv and database.seed_demo_data(conn):
        print("✓ تمت إضافة بيانات تجريبية")
    try:
        while True:
            title("نظام المتجر — القائمة الرئيسية")
            alerts = low_stock(conn)
            if alerts:
                print(f"⚠ {len(alerts)} منتج منخفض المخزون: " + "، ".join(p["name"] for p in alerts[:5]))
            print("1. بيع")
            print("2. شراء (توريد بضاعة)")
            print("3. المخزون والمنتجات")
            print("4. الفواتير")
            print("5. تقارير الأرباح")
            print("0. خروج")
            choice = ask("اختر")
            if choice == "1":
                sale_screen(conn)
            elif choice == "2":
                purchase_screen(conn)
            elif choice == "3":
                inventory_menu(conn)
            elif choice == "4":
                invoices_menu(conn)
            elif choice == "5":
                reports_menu(conn)
            elif choice == "0":
                break
    except (KeyboardInterrupt, EOFError):
        print()
    finally:
        conn.close()
        print("مع السلامة 👋")


if __name__ == "__main__":
    main()
