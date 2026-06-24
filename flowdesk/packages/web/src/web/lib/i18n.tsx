import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type Lang = "en" | "ar";

type Dict = Record<string, { en: string; ar: string }>;

export const dict: Dict = {
  // brand / nav
  appName: { en: "FlowDesk", ar: "فلو ديسك" },
  tagline: { en: "The workspace that works the way you do.", ar: "مساحة العمل التي تعمل بطريقتك." },
  features: { en: "Features", ar: "المميزات" },
  templates: { en: "Templates", ar: "القوالب" },
  pricing: { en: "Pricing", ar: "الأسعار" },
  signIn: { en: "Sign in", ar: "تسجيل الدخول" },
  signUp: { en: "Sign up", ar: "إنشاء حساب" },
  getStarted: { en: "Get started free", ar: "ابدأ مجاناً" },
  logout: { en: "Log out", ar: "تسجيل الخروج" },
  // hero
  heroEyebrow: { en: "Horizontal SaaS Workspace", ar: "منصة عمل مرنة" },
  heroTitle1: { en: "Make work feel", ar: "اجعل العمل" },
  heroTitle2: { en: "human again.", ar: "أكثر إنسانية." },
  heroSub: {
    en: "Workspaces, flexible tables, kanban boards, comments and roles — one calm place for your whole team. Bilingual, fast, yours.",
    ar: "مساحات عمل، جداول مرنة، لوحات كانبان، تعليقات وأدوار — مكان واحد هادئ لفريقك بالكامل. ثنائي اللغة، سريع، ملكك.",
  },
  openApp: { en: "Open your workspace", ar: "افتح مساحتك" },
  // features section
  featTitle: { en: "Everything a team needs. Nothing it doesn't.", ar: "كل ما يحتاجه الفريق. ولا شيء زائد." },
  feat1Title: { en: "Flexible data", ar: "بيانات مرنة" },
  feat1Desc: { en: "Typed fields — text, number, date, select, checkbox and more. Build any structure.", ar: "حقول متعددة الأنواع — نص، رقم، تاريخ، قائمة، خانة اختيار. ابنِ أي هيكل." },
  feat2Title: { en: "Table & Kanban", ar: "جدول وكانبان" },
  feat2Desc: { en: "Switch views instantly. Inline editing in tables, drag-and-drop on boards.", ar: "بدّل بين العروض فوراً. تحرير مباشر في الجداول وسحب وإفلات في اللوحات." },
  feat3Title: { en: "Filters & sort", ar: "فلاتر وفرز" },
  feat3Desc: { en: "Slice your data any way you like, right where you work.", ar: "قسّم بياناتك كما تريد، في مكان عملك مباشرة." },
  feat4Title: { en: "Comments", ar: "التعليقات" },
  feat4Desc: { en: "Discuss in context, attached to the exact record that matters.", ar: "ناقش في السياق، مرتبطاً بالسجل المعني تماماً." },
  feat5Title: { en: "Roles & invites", ar: "أدوار ودعوات" },
  feat5Desc: { en: "Owner, admin, editor, commenter, viewer. Invite by email in a click.", ar: "مالك، مدير، محرر، معلّق، مشاهد. ادعُ بالبريد بنقرة." },
  feat6Title: { en: "Templates", ar: "قوالب جاهزة" },
  feat6Desc: { en: "CRM, tasks, content, hiring and more — set up in one click.", ar: "مبيعات، مهام، محتوى، توظيف والمزيد — جاهز بنقرة." },
  templatesTitle: { en: "Start in one click", ar: "ابدأ بنقرة واحدة" },
  templatesSub: { en: "Pick a template, make it yours.", ar: "اختر قالباً واجعله ملكك." },
  ctaTitle: { en: "Ready when you are.", ar: "جاهز متى أردت." },
  ctaSub: { en: "Free to start. No credit card.", ar: "ابدأ مجاناً. بدون بطاقة." },
  // auth
  welcomeBack: { en: "Welcome back", ar: "مرحباً بعودتك" },
  createAccount: { en: "Create your account", ar: "أنشئ حسابك" },
  name: { en: "Name", ar: "الاسم" },
  email: { en: "Email", ar: "البريد الإلكتروني" },
  password: { en: "Password", ar: "كلمة المرور" },
  noAccount: { en: "Don't have an account?", ar: "ليس لديك حساب؟" },
  haveAccount: { en: "Already have an account?", ar: "لديك حساب بالفعل؟" },
  // dashboard
  yourWorkspaces: { en: "Your workspaces", ar: "مساحات عملك" },
  newWorkspace: { en: "New workspace", ar: "مساحة جديدة" },
  createWorkspace: { en: "Create workspace", ar: "إنشاء مساحة" },
  workspaceName: { en: "Workspace name", ar: "اسم المساحة" },
  noWorkspaces: { en: "No workspaces yet. Create your first one.", ar: "لا توجد مساحات بعد. أنشئ أول مساحة." },
  open: { en: "Open", ar: "فتح" },
  // workspace shell
  collections: { en: "Collections", ar: "المجموعات" },
  newCollection: { en: "New collection", ar: "مجموعة جديدة" },
  members: { en: "Members", ar: "الأعضاء" },
  settings: { en: "Settings", ar: "الإعدادات" },
  back: { en: "Back", ar: "رجوع" },
  noCollections: { en: "No collections. Add one from a template.", ar: "لا توجد مجموعات. أضف واحدة من قالب." },
  // views
  table: { en: "Table", ar: "جدول" },
  kanban: { en: "Kanban", ar: "كانبان" },
  addRecord: { en: "Add record", ar: "إضافة سجل" },
  addField: { en: "Add field", ar: "إضافة حقل" },
  newRow: { en: "New row", ar: "صف جديد" },
  export: { en: "Export", ar: "تصدير" },
  exportData: { en: "Export data", ar: "تصدير البيانات" },
  exportScope: { en: "What to export", ar: "ماذا تُصدّر" },
  exportCurrentView: { en: "Current view (filters & sort)", ar: "العرض الحالي (الفلاتر والفرز)" },
  exportAllRecords: { en: "All records", ar: "كل السجلات" },
  exportFormat: { en: "Format", ar: "الصيغة" },
  exporting: { en: "Exporting…", ar: "جارٍ التصدير…" },
  rowsCount: { en: "rows", ar: "صف" },
  filter: { en: "Filter", ar: "تصفية" },
  sort: { en: "Sort", ar: "فرز" },
  search: { en: "Search", ar: "بحث" },
  noFilter: { en: "No filter", ar: "بدون تصفية" },
  ascending: { en: "Ascending", ar: "تصاعدي" },
  descending: { en: "Descending", ar: "تنازلي" },
  delete: { en: "Delete", ar: "حذف" },
  rename: { en: "Rename", ar: "إعادة تسمية" },
  cancel: { en: "Cancel", ar: "إلغاء" },
  save: { en: "Save", ar: "حفظ" },
  // field types
  ftText: { en: "Text", ar: "نص" },
  ftLongtext: { en: "Long text", ar: "نص طويل" },
  ftNumber: { en: "Number", ar: "رقم" },
  ftDate: { en: "Date", ar: "تاريخ" },
  ftCheckbox: { en: "Checkbox", ar: "خانة اختيار" },
  ftSelect: { en: "Select", ar: "قائمة" },
  ftUrl: { en: "URL", ar: "رابط" },
  ftEmail: { en: "Email", ar: "بريد" },
  fieldName: { en: "Field name", ar: "اسم الحقل" },
  fieldType: { en: "Field type", ar: "نوع الحقل" },
  // comments
  comments: { en: "Comments", ar: "التعليقات" },
  writeComment: { en: "Write a comment…", ar: "اكتب تعليقاً…" },
  send: { en: "Send", ar: "إرسال" },
  noComments: { en: "No comments yet.", ar: "لا توجد تعليقات بعد." },
  recordDetails: { en: "Record details", ar: "تفاصيل السجل" },
  // members
  inviteMember: { en: "Invite member", ar: "دعوة عضو" },
  invite: { en: "Invite", ar: "دعوة" },
  pending: { en: "Pending", ar: "قيد الانتظار" },
  role: { en: "Role", ar: "الدور" },
  owner: { en: "Owner", ar: "مالك" },
  admin: { en: "Admin", ar: "مدير" },
  editor: { en: "Editor", ar: "محرر" },
  commenter: { en: "Commenter", ar: "معلّق" },
  viewer: { en: "Viewer", ar: "مشاهد" },
  remove: { en: "Remove", ar: "إزالة" },
  // template picker
  chooseTemplate: { en: "Choose a template", ar: "اختر قالباً" },
  use: { en: "Use", ar: "استخدام" },
  loading: { en: "Loading…", ar: "جارٍ التحميل…" },
  confirmDelete: { en: "Delete this? This cannot be undone.", ar: "حذف هذا؟ لا يمكن التراجع." },
};

interface I18nCtx {
  lang: Lang;
  dir: "rtl" | "ltr";
  t: (key: keyof typeof dict | string) => string;
  setLang: (l: Lang) => void;
  toggle: () => void;
}

const Ctx = createContext<I18nCtx | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem("lang") as Lang) || "en");

  const apply = useCallback((l: Lang) => {
    document.documentElement.lang = l;
    document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
  }, []);

  useEffect(() => { apply(lang); }, [lang, apply]);

  const setLang = useCallback((l: Lang) => {
    localStorage.setItem("lang", l);
    setLangState(l);
  }, []);

  const toggle = useCallback(() => setLang(lang === "en" ? "ar" : "en"), [lang, setLang]);

  const t = useCallback(
    (key: string) => {
      const entry = (dict as Dict)[key];
      return entry ? entry[lang] : key;
    },
    [lang],
  );

  return (
    <Ctx.Provider value={{ lang, dir: lang === "ar" ? "rtl" : "ltr", t, setLang, toggle }}>
      {children}
    </Ctx.Provider>
  );
}

export function useI18n() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useI18n outside provider");
  return c;
}
