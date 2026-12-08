import content from "@/content/promotions.json";
import { contentImageUrl, promotionImageDimensions } from "@/lib/content";

export function Promotions() {
  const promotions = content.items.filter((promotion) => promotion.enabled);
  if (!promotions.length) return null;
  return (
    <section
      id="promotions"
      aria-labelledby="promotions-heading"
      className="py-12 md:py-16 bg-background"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <h2
          id="promotions-heading"
          className="font-display text-3xl sm:text-4xl font-bold text-center mb-8"
        >
          {content.heading}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {promotions.map((promotion) => (
            <a
              key={promotion.id}
              href={contentImageUrl(promotion.image)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${promotion.title}. Open full-size promotion in a new tab.`}
              className="block overflow-hidden rounded-2xl border border-border/50 bg-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4"
            >
              <img
                src={contentImageUrl(promotion.image)}
                alt={promotion.alt}
                {...promotionImageDimensions[promotion.image]}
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
