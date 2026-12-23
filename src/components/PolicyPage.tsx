import { ArrowRight, ShieldCheck } from "lucide-react";

interface PolicyPageProps {
  lang: "ar" | "en";
  onNavigate: (path: string) => void;
}

// Written at the floor Egyptian consumer law sets for distance sales, not above and not below.
// Source: جهاز حماية المستهلك — «ما هي سياسة الإستبدال و الإسترجاع؟»
// https://cpa.gov.eg/ar-eg/بيانات-اعلامية/ArtMID/654/ArticleID/6773
export function PolicyPage({ lang, onNavigate }: PolicyPageProps) {
  const ar = lang === "ar";
  return (
    <main className="mx-auto max-w-[820px] px-5 py-10">
      <button
        type="button"
        onClick={() => onNavigate("/")}
        className="mb-6 inline-flex cursor-pointer items-center gap-2 text-[12px] text-[#C9C3B6] hover:text-[#D4AF37]"
      >
        <ArrowRight className="h-4 w-4 rotate-180" />
        {ar ? "العودة للمتجر" : "Back to store"}
      </button>

      <h1 className="midad-section-heading text-[26px] md:text-[32px]">
        {ar ? "الاستبدال والاسترجاع" : "Returns and Exchanges"}
      </h1>

      {ar ? (
        <div className="mt-6 space-y-6 text-[14px] leading-[1.9] text-[#C9C3B6]">
          <section className="midad-card p-6">
            <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
              ١٤ يوم استبدال أو استرجاع من غير سبب
            </h2>
            <p>
              عندك <strong className="text-[#F2EDE3]">١٤ يوم</strong> من يوم ما تستلم الطلب إنك تستبدل المنتج
              أو ترجّعه وتاخد فلوسك كاملة، من غير ما تقول السبب، ومن غير أي مصاريف عليك. شحن الإرجاع علينا.
            </p>
            <p className="mt-3">
              اللي بتعمله: كلّمنا على رقم الواتساب اللي في صفحة الطلب، وقول رقم الطلب والمنتج اللي عايز
              تستبدله أو ترجّعه. بنرتّب مع المورد استلام المنتج منك وبنقولك الميعاد، وبنرجّع المبلغ بنفس
              طريقة الدفع: كاش، أو تحويل على المحفظة الإلكترونية أو إنستاباي اللي تختاره.
            </p>
            <p className="mt-3">
              بنخلّص الاستبدال أو رد المبلغ خلال <strong className="text-[#F2EDE3]">أسبوع</strong> من يوم
              ما تبلّغنا.
            </p>
          </section>

          <section className="midad-card p-6">
            <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
              ٣٠ يوم لو المنتج فيه عيب
            </h2>
            <p>
              لو المنتج فيه عيب، عندك <strong className="text-[#F2EDE3]">٣٠ يوم</strong> من الاستلام إنك
              تستبدله أو ترجّعه وتاخد فلوسك، ومن غير أي تكلفة إضافية عليك. بنخلّصها خلال أسبوع من بلاغك،
              والمبلغ بيرجع بنفس طريقة الشراء.
            </p>
            <p className="mt-3">
              لو حصل خلاف على وجود عيب، من حقك تقدّم شكوى لجهاز حماية المستهلك، والجهاز هو اللي بيحكم في
              الخلاف.
            </p>
          </section>

          <section className="midad-card p-6">
            <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
              الاستثناءات اللي القانون بيسمح بيها
            </h2>
            <ul className="list-disc space-y-2 ps-5">
              <li>المنتجات اللي طبيعتها أو تغليفها ما تسمحش بإرجاعها، أو استحالة رجوعها لحالتها الأولى.</li>
              <li>المنتجات القابلة للتلف السريع.</li>
              <li>لو المنتج رجع مش في الحالة اللي كان عليها وقت البيع، بسبب منك.</li>
              <li>المنتجات المصنوعة بمواصفات خاصة طلبتها، وطابقت المواصفات.</li>
              <li>الكتب والصحف والمجلات والبرامج المعلوماتية وما يشبهها.</li>
              <li>الحلي والمجوهرات وما في حكمها.</li>
              <li>
                الملابس الداخلية وفساتين الزفاف لو اتشال غلافها الأصلي. في حالتنا: قمصان النوم واللانجيري
                بتتحسب في الحكم ده لو فتحت الغلاف الأصلي، لكن بنقبل استبدال المقاس طول ما المنتج ما اتلبسش
                والغلاف موجود.
              </li>
            </ul>
          </section>

          <section className="midad-card p-6">
            <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
              إزاي بنشتغل مع المورد، بالصراحة
            </h2>
            <p>
              إحنا بنشتغل مع مورد (مسوّق) هو اللي بيشحن الطلب ويحصّل الكاش عند الاستلام. معنى ده إنك بتشوف
              الطلب وتستلمه قبل ما تدفع، ولو مش عاجبك تقدر ترفضه من غير ما تدفع حاجة.
            </p>
            <p className="mt-3">
              الاستبدال والإرجاع بيتنفّذ عن طريق نفس المورد، فممكن ياخد من ٣ لـ ٧ أيام عمل زيادة على
              المدة اللي فوق، وبنقولك الميعاد بالظبط لما تبلّغنا.
            </p>
          </section>

          <p className="text-[12px] text-[#8A93A5]">
            السياسة دي مكتوبة على الحد اللي بيضمنه قانون حماية المستهلك المصري في البيع عن بُعد — مش أقل
            منه. لو حبيت تكلّمنا في أي حالة، رقم الواتساب على صفحة الطلب وصفحة المتجر.
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-6 text-[14px] leading-[1.9] text-[#C9C3B6]">
          <section className="midad-card p-6">
            <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">14 days, no reason needed</h2>
            <p>
              You have 14 days from delivery to exchange or return the item for a full refund, without giving
              a reason and at no cost to you. Return shipping is on us. Message the WhatsApp number on your
              order page with your order code, we arrange collection with our supplier and confirm the date,
              and the refund goes back by the same payment method. We complete it within a week of your
              request.
            </p>
          </section>
          <section className="midad-card p-6">
            <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">30 days for a defect</h2>
            <p>
              If the item is defective you have 30 days from delivery to exchange it or get your money back,
              at no extra cost, completed within a week of your report. Disputes over a defect can go to the
              Egyptian Consumer Protection Agency.
            </p>
          </section>
          <section className="midad-card p-6">
            <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">Legal exceptions</h2>
            <p>
              Items whose nature or packaging prevents return, perishable goods, items returned in a
              different condition for a reason attributable to the customer, custom-made items, books and
              software, jewellery, and underwear or wedding dresses whose packaging has been removed.
              Nightwear and lingerie fall under that last exception once the original packaging is opened,
              but we still exchange a size as long as the item is unworn and the packaging is intact.
            </p>
          </section>
          <section className="midad-card p-6">
            <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">How we work, plainly</h2>
            <p>
              Our supplier ships the order and collects cash on delivery, so you see the parcel before you
              pay and can refuse it at no charge. Exchanges and returns run through the same supplier, which
              can add 3 to 7 working days, and we confirm the exact date when you contact us.
            </p>
          </section>
          <p className="text-[12px] text-[#8A93A5]">
            This policy is written at the floor Egyptian consumer law guarantees for distance sales, not
            below it.
          </p>
        </div>
      )}

      <div className="mt-8 flex items-center gap-2 text-[12px] text-[#8A93A5]">
        <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
        <span>{ar ? "جهاز حماية المستهلك: ١٩٥٨٨" : "Consumer Protection Agency: 19588"}</span>
      </div>
    </main>
  );
}
