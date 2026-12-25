import crypto from "node:crypto";
import { buildEditionArtifactBuffer } from "./artifacts.ts";
import { putEditionFileChunk } from "./editionFiles.ts";
import { getDoc, patchDoc, setDoc } from "./firestore.ts";
import type { Edition, Product, PublicSettings } from "../src/shared/types.ts";

export const FLAGSHIP_SLUG = "home-budget-planner-2027";
export const FLAGSHIP_PRODUCT_ID = "prd_flagship_budget_2027";
export const FLAGSHIP_PRICE_EGP_MINOR = 19900; // 199.00 EGP
export const FLAGSHIP_PRICE_USD_MINOR = 400; // $4.00 USD

const CHUNK_BYTES = 480_000;

export function buildFlagshipProduct(): Product {
  const now = new Date().toISOString();
  return {
    id: FLAGSHIP_PRODUCT_ID,
    type: "ebook",
    physical: false,
    flagship: true,
    category: "digital",
    title: "دفتر ميزانية البيت ٢٠٢٧",
    titleEn: "Home Budget Planner 2027",
    subtitle: "نظام عملي شهري لتنظيم دخل البيت، ضبط المصاريف اليومية، وبناء ادخار حقيقي طول سنة ٢٠٢٧.",
    description:
      "دفتر ميزانية البيت ٢٠٢٧ مصمم خصيصاً للأسرة المصرية والعربية اللي عايزة تعرف فلوسها بتروح فين وتتحكم في المصروفات من غير تعقيد. يشمل ١٢ شهراً كاملاً، جداول الدخل والفواتير، خطة سداد الديون، صندوق الطوارئ، ومراجعة شهرية واضحة تساعدك توصل لآخر الشهر براحة بال.",
    descriptionEn:
      "A practical 12-month household budget planner in Arabic designed to track income, bills, daily expenses, debt payoff, and savings goals throughout 2027.",
    language: "ar",
    targetMarket: "EG",
    features: [
      "١٢ خطة شهرية كاملة جاهزة للطباعة أو الاستخدام على التابلت",
      "جدول مصاريف البيت اليومية والأسبوعية بتصنيفات واضحة",
      "خطة صندوق الطوارئ وأهداف الادخار السنوية",
      "صفحة تتبّع الالتزامات والفواتير الثابتة ومواعيد السداد",
      "خطة مصاريف المواسم (رمضان، العيد، المدارس، الإجازات)",
      "ملخص مراجعة نهاية الشهر لتحديد فرص التوفير الحقيقية",
    ],
    items: [
      {
        title: "بداية السنة وتحديد الأهداف المالية",
        body: "قبل ما تسجّل أول مصروف، اكتب دخلك الشهري الثابت والمتغير، وحدد ٣ أهداف مالية واقعية لسنة ٢٠٢٧ مثل صندوق طوارئ يغطي ٣ شهور، أو سداد التزام معيّن، أو ادخار لمناسبة مهمة. وجود رقم واضح بيحوّل التوفير من أمنية لخطة قابلة للتنفيذ.",
        keyTakeaway: "قسّم أهدافك المالية السنوية إلى مبلغ شهري ثابت يُحوّل أول الشهر.",
      },
      {
        title: "تقسيم الدخل الشهري بقاعدة واقعية",
        body: "سجّل إجمالي الدخل في أعلى صفحة الشهر، ثم وزّعه على ٣ خانات رئيسية: الأساسيات (سكن، أكل، مواصلات، فواتير)، والالتزامات والادخار، والمصاريف المرنة والترفيه. القاعدة المبدئية ٥٠ / ٣٠ / ٢٠ ويمكنك تعديل النسب حسب ظروف بيتك الفعلية.",
        keyTakeaway: "الادخار أول بند يُدفع في الشهر، مش اللي بيتبقّى آخر الشهر.",
      },
      {
        title: "تتبّع الفواتير الثابتة ومواعيدها",
        body: "جمع الكهرباء، الغاز، المياه، الإنترنت، الإيجار، الأقساط، واشتراكات الأولاد في جدول واحد بتاريخ الاستحقاق والمبلغ المتوقع والمبلغ الفعلي. ده بيمنع المفاجآت والغرامات وبيخلّي رؤية التزامات الشهر واضحة من يوم ١.",
        keyTakeaway: "مراجعة جدول الفواتير أسبوعياً تحميك من الضغط المالي المفاجئ.",
      },
      {
        title: "إدارة مصاريف البقالة والمطبخ أسبوعياً",
        body: "أكبر نزيف غير مرئي في ميزانية البيت بيكون في المشتريات اليومية المتفرقة. قسّم ميزانية الأكل على ٤ أسابيع، واكتب قائمة مشتريات قبل النزول، وسجّل الإجمالي في نهاية كل أسبوع لمراقبة الفرق عن السقف المحدد.",
        keyTakeaway: "تقسيم ميزانية البقالة أسبوعياً أسهل وأدق من إدارتها شهرياً.",
      },
      {
        title: "ميزانية المواسم (رمضان والعيد والمدارس)",
        body: "بدل ما المصاريف الموسمية تكسر ميزانية شهر كامل، خصّص صندوقاً موسمياً صغيراً كل شهر. الدفتر يضم صفحات مخصصة لرمضان والعيد والمدارس والكسوة حتى تدخل كل موسم وأنت مستعد ومرتاح.",
        keyTakeaway: "الاستعداد المبكر للمواسم يلغي الحاجة للاقتراض أو الضغط المفاجئ.",
      },
      {
        title: "خطة سداد الديون وبناء صندوق الطوارئ",
        body: "رتّب أي التزامات أو أقساط قائمة من الأصغر للأكبر أو حسب الأعلى تكلفة، وحدد دفعة شهرية ثابتة لها. في الوقت نفسه ابدأ ببناء احتياطي طوارئ تدريجي لا يُلمس إلا للضرورة القصوى.",
        keyTakeaway: "الاستقرار يبدأ لما تتخلص من الفجوة بين الدخل والمصروف.",
      },
      {
        title: "مراجعة نهاية الشهر والتعديل للشهر الجديد",
        body: "خذ ١٥ دقيقة في آخر يوم من الشهر لمقارنة المتوقع بالفعلي: ما البند اللي زاد عن المخطط؟ إيه المصروف اللي ممكن نستغنى عنه الشهر الجاي؟ وكم وفّرنا فعلياً؟ التراكم البسيط هو اللي بيصنع فرق حقيقي خلال سنة كاملة.",
        keyTakeaway: "ميزانية ناجحة هي اللي تتحسن كل شهر بناءً على أرقامك الحقيقية.",
      },
    ],
    assets: [],
    designConfig: {
      theme: "navy-gold",
      coverTitle: "دفتر ميزانية البيت ٢٠٢٧",
      coverSubtitle: "خطة ١٢ شهراً لتنظيم المصاريف والادخار",
      coverFormatLabel: "PDF رقمي قابل للطباعة",
      coverImageUrl: "/images/budget-cover.jpg",
      previewImages: [],
      accentRule: true,
    },
    status: "published",
    priceEGPMinor: FLAGSHIP_PRICE_EGP_MINOR,
    priceUSDMinor: FLAGSHIP_PRICE_USD_MINOR,
    slug: FLAGSHIP_SLUG,
    deliveryKind: "file",
    createdAt: now,
    updatedAt: now,
  };
}

export async function seedFlagshipBudgetPlanner(settings: PublicSettings): Promise<{
  ok: true;
  slug: string;
  productId: string;
  bytes: number;
  checksum: string;
  chunks: number;
}> {
  const product = buildFlagshipProduct();
  const now = new Date().toISOString();

  const existingEd = await getDoc<Edition>("editions", FLAGSHIP_SLUG).catch(() => null);
  const edition: Edition = {
    slug: FLAGSHIP_SLUG,
    productId: product.id,
    type: "ebook",
    physical: false,
    flagship: true,
    category: "digital",
    title: product.title,
    titleEn: product.titleEn,
    subtitle: product.subtitle || "",
    description: product.description,
    priceEGPMinor: FLAGSHIP_PRICE_EGP_MINOR,
    priceUSDMinor: FLAGSHIP_PRICE_USD_MINOR,
    pages: 16,
    format: "PDF رقمي قابل للطباعة",
    coverImageUrl: "/images/budget-cover.jpg",
    previewImages:
      existingEd?.previewImages && existingEd.previewImages.length >= 3
        ? existingEd.previewImages
        : [],
    features: product.features ?? [],
    deliveryKind: "file",
    downloadPath: `edition_files/${FLAGSHIP_SLUG}`,
    artifactContentType: "application/pdf",
    artifactFilename: `${FLAGSHIP_SLUG}.pdf`,
    status: "published",
    createdAt: existingEd?.createdAt || now,
    updatedAt: now,
  };

  // Build real Arabic PDF buffer
  const built = await buildEditionArtifactBuffer(product, edition, settings);
  const buffer = built.buffer;
  const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
  const totalChunks = Math.max(1, Math.ceil(buffer.byteLength / CHUNK_BYTES));

  for (let i = 0; i < totalChunks; i += 1) {
    const slice = buffer.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
    await putEditionFileChunk({
      slug: FLAGSHIP_SLUG,
      index: i,
      totalChunks,
      data: slice.toString("base64"),
      checksum,
      bytes: buffer.byteLength,
      contentType: "application/pdf",
      filename: `${FLAGSHIP_SLUG}.pdf`,
      final: i === totalChunks - 1,
    });
  }

  edition.pages = built.pages;
  await setDoc("products", product.id, product as unknown as Record<string, unknown>, {
    merge: true,
  });
  await setDoc("editions", FLAGSHIP_SLUG, edition as unknown as Record<string, unknown>, {
    merge: true,
  });
  await patchDoc("products", product.id, {
    status: "published",
    slug: FLAGSHIP_SLUG,
    updatedAt: now,
  }).catch(() => undefined);

  return {
    ok: true,
    slug: FLAGSHIP_SLUG,
    productId: product.id,
    bytes: buffer.byteLength,
    checksum,
    chunks: totalChunks,
  };
}
