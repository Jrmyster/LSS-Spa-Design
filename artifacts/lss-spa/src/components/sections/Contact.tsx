import { motion } from "framer-motion";
import { MapPin, Phone, Mail, MessageSquare, Clock, Navigation, Info } from "lucide-react";
import { PartnerSpotlight } from "@/components/sections/PartnerSpotlight";
import { Button } from "@/components/ui/button";

const MAPS_URL =
  "https://maps.google.com/?q=N89W16800+Appleton+Avenue,+Menomonee+Falls,+WI+53051";

export function Contact() {
  return (
    <section id="contact" className="py-24 bg-background border-t border-border/50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-16">

          {/* Contact Info */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
          >
            <h2 className="text-3xl md:text-5xl font-display text-foreground mb-6">Get in Touch</h2>
            <p className="text-lg text-muted-foreground mb-10">
              Ready to start your wellness journey? Book an appointment online or reach out with any questions about our treatments.
            </p>

            <div className="space-y-8 mb-12">
              {/* Address */}
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm shrink-0 border border-border">
                  <MapPin className="w-5 h-5 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold text-foreground text-lg">Location</h3>
                  <p className="text-muted-foreground">
                    N89W16800 Appleton Avenue<br />
                    Menomonee Falls, WI 53051
                  </p>
                  <p className="text-xs text-emerald-700 font-semibold mt-1">
                    Inside Peace Yoga Studio &amp; Wellness Center
                  </p>
                  <div className="mt-2 flex items-start gap-1.5 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 max-w-xs">
                    <Info className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                    <p className="text-xs text-emerald-800 leading-snug">
                      Enter through the main Peace Yoga entrance — listed under the <strong>Esthetician &amp; Clinician</strong> section.
                    </p>
                  </div>
                  <a
                    href={MAPS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 mt-3 text-sm text-secondary font-medium hover:underline"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    Get Directions
                  </a>
                </div>
              </div>

              {/* Phone */}
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm shrink-0 border border-border">
                  <Phone className="w-5 h-5 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold text-foreground text-lg">Phone</h3>
                  <a
                    href="tel:+18339245620"
                    className="text-muted-foreground hover:text-secondary transition-colors"
                  >
                    (833) 924-5620
                  </a>
                </div>
              </div>

              {/* Email */}
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm shrink-0 border border-border">
                  <Mail className="w-5 h-5 text-secondary" />
                </div>
                <div>
                  <h3 className="font-semibold text-foreground text-lg">Email</h3>
                  <a
                    href="mailto:lsswellness73@icloud.com"
                    className="text-muted-foreground hover:text-secondary transition-colors break-all"
                  >
                    lsswellness73@icloud.com
                  </a>
                </div>
              </div>

              {/* Hours */}
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm shrink-0 border border-border mt-1">
                  <Clock className="w-5 h-5 text-secondary" />
                </div>
                <div className="flex-1">
                  {/* SPA HOURS card */}
                  <div className="rounded-2xl border border-secondary/20 bg-white shadow-sm overflow-hidden">
                    {/* Header */}
                    <div className="bg-secondary/10 border-b border-secondary/15 px-5 py-3 text-center">
                      <h3 className="font-bold text-foreground text-base uppercase tracking-widest underline decoration-2 underline-offset-2">
                        SPA HOURS
                      </h3>
                    </div>
                    {/* Schedule grid */}
                    <div className="px-5 py-4">
                      <div className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm font-mono">
                        {[
                          { day: "Tuesday",   time: "2 pm – 8 pm",  open: true  },
                          { day: "Wednesday", time: "2 pm – 8 pm",  open: true  },
                          { day: "Thursday",  time: "2 pm – 8 pm",  open: true  },
                          { day: "Friday",    time: "Closed",        open: false },
                          { day: "Saturday",  time: "11 am – 6 pm", open: true  },
                          { day: "Sunday",    time: "1 pm – 6 pm",  open: true  },
                          { day: "Monday",    time: "Closed",        open: false },
                        ].map(({ day, time, open }) => (
                          <div key={day} className="contents">
                            <span className={`font-bold ${open ? "text-foreground" : "text-muted-foreground"}`}>
                              {day}
                            </span>
                            <span className={`${open ? "text-foreground" : "text-muted-foreground/70 italic"}`}>
                              {time}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    {/* Note */}
                    <div className="border-t border-border/40 px-5 py-3 bg-amber-50/60">
                      <p className="text-[11px] text-muted-foreground leading-snug">
                        <span className="font-semibold text-amber-700">Note:</span> Hours are subject to change.
                        For the most accurate availability, please check our{" "}
                        <a
                          href="https://lss-spa-wellness-llc.square.site/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-secondary underline underline-offset-2 hover:text-secondary/80 transition-colors"
                        >
                          booking calendar
                        </a>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4">
              <Button size="lg" className="rounded-full text-base px-8 h-14" asChild>
                <a href="https://lss-spa-wellness-llc.square.site/" target="_blank" rel="noopener noreferrer">
                  Book Online via Square
                </a>
              </Button>
              <Button size="lg" variant="outline" className="rounded-full text-base px-8 h-14" asChild>
                <a href={MAPS_URL} target="_blank" rel="noopener noreferrer">
                  <Navigation className="w-4 h-4 mr-2" />
                  Get Directions
                </a>
              </Button>
            </div>
          </motion.div>

          {/* Direct Contact */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="bg-white p-8 md:p-10 rounded-3xl shadow-xl border border-border/50 relative overflow-hidden self-start"
          >
            <div aria-hidden="true" className="absolute top-0 right-0 w-32 h-32 bg-primary/5 rounded-bl-full"></div>
            <div className="relative z-10">
              <h3 className="text-2xl font-display font-semibold mb-4">Contact Kim</h3>
              <p className="text-muted-foreground mb-8">
                Have a question about a treatment or your visit? Get in touch by email, phone, or text.
              </p>

              <div className="space-y-4">
                <Button className="w-full h-14 rounded-xl text-base" asChild>
                  <a href="mailto:lsswellness73@icloud.com">
                    <Mail aria-hidden="true" />
                    Email Kim
                  </a>
                </Button>
                <p className="text-sm text-muted-foreground text-center break-all">
                  lsswellness73@icloud.com
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Button variant="outline" className="w-full h-14 rounded-xl text-base" asChild>
                    <a href="tel:+18339245620">
                      <Phone aria-hidden="true" />
                      Call
                    </a>
                  </Button>
                  <Button variant="outline" className="w-full h-14 rounded-xl text-base" asChild>
                    <a href="sms:+18339245620">
                      <MessageSquare aria-hidden="true" />
                      Text
                    </a>
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground text-center">
                  (833) 924-5620
                </p>
              </div>

              <p className="mt-6 text-sm text-muted-foreground">
                Email and text buttons open your device’s apps so you can write and send your message.
              </p>
            </div>
          </motion.div>

        </div>

        {/* Find Us + Partner Spotlight + Map */}
        <PartnerSpotlight />

      </div>
    </section>
  );
}
