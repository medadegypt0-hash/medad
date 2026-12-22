// Shipping inside Egypt. مسوّق ships the parcel and the customer pays the courier on delivery,
// so this money is collected by the supplier and never comes out of our product price.
export interface ShippingBand {
  id: string;
  labelAr: string;
  feeEGPMinor: number;
  governorates: string[];
}

export const SHIPPING_BANDS: ShippingBand[] = [
  {
    id: "cairo_giza_alex",
    labelAr: "القاهرة والجيزة والإسكندرية",
    feeEGPMinor: 9500,
    governorates: ["القاهرة", "الجيزة", "الإسكندرية"],
  },
  {
    id: "delta_canal",
    labelAr: "الدلتا والقناة",
    feeEGPMinor: 10000,
    governorates: [
      "القليوبية",
      "الشرقية",
      "الدقهلية",
      "الغربية",
      "المنوفية",
      "البحيرة",
      "كفر الشيخ",
      "دمياط",
      "بورسعيد",
      "الإسماعيلية",
      "السويس",
    ],
  },
  {
    id: "upper_egypt",
    labelAr: "الصعيد والمناطق البعيدة",
    feeEGPMinor: 10500,
    governorates: [
      "الفيوم",
      "بني سويف",
      "المنيا",
      "أسيوط",
      "سوهاج",
      "قنا",
      "الأقصر",
      "أسوان",
      "البحر الأحمر",
      "الوادي الجديد",
      "مطروح",
      "شمال سيناء",
      "جنوب سيناء",
    ],
  },
];

export const GOVERNORATES: string[] = SHIPPING_BANDS.flatMap((band) => band.governorates);

export function shippingBandForGovernorate(governorate: string): ShippingBand {
  const wanted = String(governorate || "").trim();
  return (
    SHIPPING_BANDS.find((band) => band.governorates.includes(wanted)) ??
    SHIPPING_BANDS[SHIPPING_BANDS.length - 1]
  );
}

export function shippingFeeForGovernorate(governorate: string): number {
  if (!String(governorate || "").trim()) return 0;
  return shippingBandForGovernorate(governorate).feeEGPMinor;
}

export function shippingSummaryAr(): string {
  return SHIPPING_BANDS.map(
    (band) => `${band.feeEGPMinor / 100} ج.م ${band.labelAr}`
  ).join(" · ");
}
