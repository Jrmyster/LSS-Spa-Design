const promotions = [
  {
    file: "gift-certificates.jpg",
    title: "Gift certificates",
    alt: "Gift certificates available. Inquire at your next appointment.",
    width: 1200,
    height: 630,
  },
  {
    file: "review-discount.webp",
    title: "Review discount",
    alt: "Share Your Experience & Save! $25 off. Submit a review and get $25 off your next service.",
    width: 1733,
    height: 908,
  },
  {
    file: "image-vital-c.webp",
    title: "IMAGE Vital C promotion",
    alt: "Purchase $150 in IMAGE Vital C products and receive the pictured velvet tote.",
    width: 1727,
    height: 911,
  },
  {
    file: "clarity-gifts.webp",
    title: "Clarity product gifts",
    alt: "Clarity promotion: purchase $100 or $200 in products and get the corresponding gifts pictured.",
    width: 1727,
    height: 911,
  },
];

export function Promotions() {
  return (
    <section
      id="promotions"
      aria-labelledby="promotions-heading"
      className="py-12 md:py-16 bg-background scroll-mt-24"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <h2
          id="promotions-heading"
          className="font-display text-3xl sm:text-4xl font-bold text-center mb-8"
        >
          Promotions
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {promotions.map((promotion) => (
            <a
              key={promotion.file}
              href={`${import.meta.env.BASE_URL}images/promotions/${promotion.file}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${promotion.title}. Open full-size promotion in a new tab.`}
              className="block overflow-hidden rounded-2xl border border-border/50 bg-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4"
            >
              <img
                src={`${import.meta.env.BASE_URL}images/promotions/${promotion.file}`}
                alt={promotion.alt}
                width={promotion.width}
                height={promotion.height}
                loading="lazy"
                decoding="async"
                className="block w-full h-auto"
              />
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
