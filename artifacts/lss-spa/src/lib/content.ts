import businessContent from "@/content/business.json";
import services from "@/content/services.json";
import packages from "@/content/packages.json";
import promotions from "@/content/promotions.json";

export const business = businessContent;
export const BOOKING_URL = business.bookingUrl;
export const PHONE_DISPLAY = business.phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
export const PHONE_URL = `tel:${business.phone}`;
export const SMS_URL = `sms:${business.phone}`;
export const EMAIL_URL = `mailto:${business.email}`;
export const PREVIEW_MODE = import.meta.env.VITE_SITE_PREVIEW === "true";
export const BACKEND_PREVIEW_MODE = import.meta.env.VITE_BACKEND_PREVIEW === "true";
export const HAS_PROMOTIONS = promotions.items.some((promotion) => promotion.enabled);

export function hoursForDisplay(showMinutes = false) {
  const format = (value: string) => {
    const [hour, minute] = value.split(":").map(Number);
    return `${hour % 12 || 12}${showMinutes || minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour < 12 ? "am" : "pm"}`;
  };
  return business.hours.map((row) => ({
    day: row.day,
    open: !row.closed,
    time: row.closed ? "Closed" : `${format(row.opens)} – ${format(row.closes)}`,
  }));
}

export function contentImageUrl(image: string) {
  return `${import.meta.env.BASE_URL}${image.replace(/^\//, "")}`;
}

// Preserve reserved space for the four existing assets. New uploads use their natural dimensions.
export const promotionImageDimensions: Record<string, { width: number; height: number }> = {
  "/images/promotions/gift-certificates.jpg": { width: 1200, height: 630 },
  "/images/promotions/review-discount.webp": { width: 1733, height: 908 },
  "/images/promotions/image-vital-c.webp": { width: 1727, height: 911 },
  "/images/promotions/clarity-gifts.webp": { width: 1727, height: 911 },
};

// Stable IDs let the editor reorder entries without changing linked prices.
export function servicePrice(id: string) {
  return services.facials.find((service) => service.id === id)!.price;
}
export function addonPrice(id: string) {
  return services.addons.find((service) => service.id === id)!;
}
export function packagePrice(id: string) {
  return [...packages.cryo, ...packages.rf].find((item) => item.id === id)!;
}
