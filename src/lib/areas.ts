/** MBA Research instructional-area codes → names. Unknown codes fall back to the code itself. */
const AREAS: Record<string, string> = {
  BL: "Business Law",
  CM: "Channel Management",
  CO: "Communication Skills",
  CR: "Customer Relations",
  EC: "Economics",
  EI: "Emotional Intelligence",
  EN: "Entrepreneurship",
  FI: "Financial Analysis",
  FM: "Financial-Information Management",
  HR: "Human Resources Management",
  IM: "Marketing-Information Management",
  KM: "Knowledge Management",
  MK: "Marketing",
  MP: "Market Planning",
  NF: "Information Management",
  OP: "Operations",
  PD: "Professional Development",
  PI: "Pricing",
  PJ: "Project Management",
  PM: "Product/Service Management",
  PR: "Promotion",
  QM: "Quality Management",
  RM: "Risk Management",
  SE: "Selling",
  SM: "Strategic Management",
};

export function areaName(area: string | undefined | null): string {
  if (!area) return "Other";
  return AREAS[area] ?? area;
}
