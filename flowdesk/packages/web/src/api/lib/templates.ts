import type { FieldType, SelectOption } from "../database/schema";

export interface TemplateField {
  name: string;
  nameAr: string;
  type: FieldType;
  options?: SelectOption[];
}

export interface TemplateRecord {
  [fieldName: string]: unknown;
}

export interface Template {
  id: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  icon: string;
  category: string;
  collectionName: string;
  collectionNameAr: string;
  kanbanField?: string; // field name used for kanban grouping
  fields: TemplateField[];
  seed: TemplateRecord[];
}

const C = {
  coral: "#E8765A",
  sky: "#5B9BD5",
  violet: "#8B7BD8",
  mint: "#4CB89A",
  amber: "#F5C542",
  rose: "#D96B8E",
  slate: "#7A8699",
  green: "#1F4D3A",
};

export const TEMPLATES: Template[] = [
  {
    id: "task-tracker",
    name: "Task Tracker",
    nameAr: "متابعة المهام",
    description: "Plan, assign and track team tasks across stages.",
    descriptionAr: "خطط وتابع مهام الفريق عبر المراحل.",
    icon: "✅",
    category: "Productivity",
    collectionName: "Tasks",
    collectionNameAr: "المهام",
    kanbanField: "Status",
    fields: [
      { name: "Title", nameAr: "العنوان", type: "text" },
      { name: "Assignee", nameAr: "المسؤول", type: "text" },
      {
        name: "Status",
        nameAr: "الحالة",
        type: "select",
        options: [
          { label: "Todo", color: C.slate },
          { label: "In Progress", color: C.sky },
          { label: "Review", color: C.amber },
          { label: "Done", color: C.mint },
        ],
      },
      {
        name: "Priority",
        nameAr: "الأولوية",
        type: "select",
        options: [
          { label: "Low", color: C.slate },
          { label: "Medium", color: C.amber },
          { label: "High", color: C.coral },
        ],
      },
      { name: "Due Date", nameAr: "تاريخ الاستحقاق", type: "date" },
      { name: "Done", nameAr: "مكتمل", type: "checkbox" },
    ],
    seed: [
      { Title: "Design landing page", Assignee: "Sara", Status: "In Progress", Priority: "High", Done: false },
      { Title: "Set up database", Assignee: "Omar", Status: "Done", Priority: "High", Done: true },
      { Title: "Write API docs", Assignee: "Lina", Status: "Todo", Priority: "Medium", Done: false },
      { Title: "QA test suite", Assignee: "Ali", Status: "Review", Priority: "Medium", Done: false },
    ],
  },
  {
    id: "crm",
    name: "Sales CRM",
    nameAr: "إدارة المبيعات",
    description: "Track leads and deals through your pipeline.",
    descriptionAr: "تابع العملاء والصفقات عبر مسار المبيعات.",
    icon: "🤝",
    category: "Sales",
    collectionName: "Deals",
    collectionNameAr: "الصفقات",
    kanbanField: "Stage",
    fields: [
      { name: "Company", nameAr: "الشركة", type: "text" },
      { name: "Contact", nameAr: "جهة الاتصال", type: "text" },
      { name: "Email", nameAr: "البريد", type: "email" },
      {
        name: "Stage",
        nameAr: "المرحلة",
        type: "select",
        options: [
          { label: "Lead", color: C.slate },
          { label: "Contacted", color: C.sky },
          { label: "Proposal", color: C.violet },
          { label: "Negotiation", color: C.amber },
          { label: "Won", color: C.mint },
          { label: "Lost", color: C.coral },
        ],
      },
      { name: "Value", nameAr: "القيمة", type: "number" },
      { name: "Close Date", nameAr: "تاريخ الإغلاق", type: "date" },
    ],
    seed: [
      { Company: "Acme Inc", Contact: "John Doe", Email: "john@acme.com", Stage: "Proposal", Value: 12000 },
      { Company: "Globex", Contact: "Mary Smith", Email: "mary@globex.com", Stage: "Won", Value: 45000 },
      { Company: "Initech", Contact: "Bill Lumberg", Email: "bill@initech.com", Stage: "Lead", Value: 8000 },
      { Company: "Hooli", Contact: "Gavin B", Email: "gavin@hooli.com", Stage: "Negotiation", Value: 30000 },
    ],
  },
  {
    id: "content-calendar",
    name: "Content Calendar",
    nameAr: "تقويم المحتوى",
    description: "Plan and schedule content across channels.",
    descriptionAr: "خطط وجدول المحتوى عبر القنوات.",
    icon: "📅",
    category: "Marketing",
    collectionName: "Posts",
    collectionNameAr: "المنشورات",
    kanbanField: "Status",
    fields: [
      { name: "Title", nameAr: "العنوان", type: "text" },
      {
        name: "Channel",
        nameAr: "القناة",
        type: "select",
        options: [
          { label: "Instagram", color: C.rose },
          { label: "LinkedIn", color: C.sky },
          { label: "Twitter/X", color: C.slate },
          { label: "Blog", color: C.mint },
        ],
      },
      {
        name: "Status",
        nameAr: "الحالة",
        type: "select",
        options: [
          { label: "Idea", color: C.slate },
          { label: "Draft", color: C.amber },
          { label: "Scheduled", color: C.violet },
          { label: "Published", color: C.mint },
        ],
      },
      { name: "Publish Date", nameAr: "تاريخ النشر", type: "date" },
      { name: "Link", nameAr: "الرابط", type: "url" },
    ],
    seed: [
      { Title: "Product launch teaser", Channel: "Instagram", Status: "Scheduled" },
      { Title: "How we built FlowDesk", Channel: "Blog", Status: "Draft" },
      { Title: "Hiring announcement", Channel: "LinkedIn", Status: "Published" },
    ],
  },
  {
    id: "bug-tracker",
    name: "Bug Tracker",
    nameAr: "تتبع الأخطاء",
    description: "Log, triage and resolve software issues.",
    descriptionAr: "سجّل وصنّف وحل المشكلات البرمجية.",
    icon: "🐞",
    category: "Engineering",
    collectionName: "Issues",
    collectionNameAr: "المشكلات",
    kanbanField: "Status",
    fields: [
      { name: "Summary", nameAr: "الملخص", type: "text" },
      {
        name: "Severity",
        nameAr: "الخطورة",
        type: "select",
        options: [
          { label: "Low", color: C.slate },
          { label: "Medium", color: C.amber },
          { label: "High", color: C.coral },
          { label: "Critical", color: C.rose },
        ],
      },
      {
        name: "Status",
        nameAr: "الحالة",
        type: "select",
        options: [
          { label: "Open", color: C.coral },
          { label: "In Progress", color: C.sky },
          { label: "Fixed", color: C.mint },
          { label: "Closed", color: C.slate },
        ],
      },
      { name: "Reporter", nameAr: "المبلّغ", type: "text" },
    ],
    seed: [
      { Summary: "Login button unresponsive", Severity: "High", Status: "Open", Reporter: "Sara" },
      { Summary: "Typo on pricing page", Severity: "Low", Status: "Fixed", Reporter: "Omar" },
      { Summary: "Data export crashes", Severity: "Critical", Status: "In Progress", Reporter: "Lina" },
    ],
  },
  {
    id: "applicant-tracker",
    name: "Hiring Pipeline",
    nameAr: "مسار التوظيف",
    description: "Track candidates through your hiring stages.",
    descriptionAr: "تابع المرشحين عبر مراحل التوظيف.",
    icon: "👥",
    category: "HR",
    collectionName: "Candidates",
    collectionNameAr: "المرشحون",
    kanbanField: "Stage",
    fields: [
      { name: "Name", nameAr: "الاسم", type: "text" },
      { name: "Role", nameAr: "الوظيفة", type: "text" },
      { name: "Email", nameAr: "البريد", type: "email" },
      {
        name: "Stage",
        nameAr: "المرحلة",
        type: "select",
        options: [
          { label: "Applied", color: C.slate },
          { label: "Screening", color: C.sky },
          { label: "Interview", color: C.violet },
          { label: "Offer", color: C.amber },
          { label: "Hired", color: C.mint },
          { label: "Rejected", color: C.coral },
        ],
      },
    ],
    seed: [
      { Name: "Amine K", Role: "Frontend Dev", Email: "amine@mail.com", Stage: "Interview" },
      { Name: "Yasmine B", Role: "Designer", Email: "yasmine@mail.com", Stage: "Offer" },
      { Name: "Karim Z", Role: "Backend Dev", Email: "karim@mail.com", Stage: "Applied" },
    ],
  },
  {
    id: "blank",
    name: "Blank Collection",
    nameAr: "مجموعة فارغة",
    description: "Start from scratch with a simple table.",
    descriptionAr: "ابدأ من الصفر بجدول بسيط.",
    icon: "📋",
    category: "Basic",
    collectionName: "Untitled",
    collectionNameAr: "بدون عنوان",
    fields: [
      { name: "Name", nameAr: "الاسم", type: "text" },
      { name: "Notes", nameAr: "ملاحظات", type: "longtext" },
      { name: "Done", nameAr: "مكتمل", type: "checkbox" },
    ],
    seed: [],
  },
];

export function getTemplate(id: string): Template | undefined {
  return TEMPLATES.find((t) => t.id === id);
}
