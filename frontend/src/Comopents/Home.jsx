import { Children, cloneElement, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon, JourneyCTA } from "../Common/SiteUI";
import { TravelPhoto } from "../Common/TravelUI";
import { PromotionDisplay } from "../Common/Promotions";
import phoneHeroImage from "../assets/SliderImg/Phone view.webp";
import desktopHeroImage from "../assets/SliderImg/slider (2).png";
import {
  destinationPath, destinations, indiaJourneys, indiaPath,
  packagePath, regionPath, regions, tourPackages,
} from "../Common/travelCatalog";
import "./Home.css";

const featuredPlaces = ["rajasthan", "kerala", "himachal-pradesh", "sikkim", "uttar-pradesh", "tamil-nadu", "uttarakhand", "madhya-pradesh"];
const featuredJourneys = ["kashmir", "andaman", "kathmandu-tour", "sri-lanka-5d-4n"];
const destinationCards = featuredPlaces.map((slug) => destinations.find((item) => item.slug === slug)).filter(Boolean);
const journeyCards = featuredJourneys.map((slug) => indiaJourneys.find((item) => item.slug === slug)).filter(Boolean);
const regionNames = Object.fromEntries(regions.map(({ slug, title }) => [slug, title]));
const heroTitleLead = "Discover India.";
const heroTitleAccent = "Travel your way.";
const heroTitleLength = heroTitleLead.length + heroTitleAccent.length;

const shortcuts = [
  { title: "Tour packages", detail: "Browse itineraries", icon: "compass", tone: "sage", to: "/tour-packages" },
  { title: "Buddhist tours", detail: "Explore sacred sites", icon: "sun", tone: "gold", to: "/buddhist-tours-in-india" },
  { title: "India & beyond", detail: "Discover nearby escapes", icon: "globe", tone: "blue", to: "/india" },
  { title: "Plan your trip", detail: "Request a custom quote", icon: "chat", tone: "rose", to: "/request-quote" },
];

const travelBenefits = [
  { icon: "globe", title: "TripAdvisor award-winning company", description: "We've received a Certificate of Excellence award from TripAdvisor." },
  { icon: "compass", title: "100% customizable", description: "Shape your route, stays and pace around the way you like to travel." },
  { icon: "pin", title: "Local experts. Middleman-free pricing.", description: "Book directly with the local team that plans and supports your journey." },
  { icon: "check", title: "No hidden charges", description: "We explain the cost of travel permits, lodging and meals before you book." },
];

const travelSupport = [
  { icon: "globe", title: "30 travel associates", detail: "Across India" },
  { icon: "pin", title: "4 local offices", detail: "On-the-ground support" },
  { icon: "chat", title: "Multilingual guides", detail: "Local knowledge" },
  { icon: "sun", title: "24/7 assistance", detail: "Throughout your trip" },
];

const planningSteps = [
  { title: "Share your ideas", description: "Tell us where you want to go, when you can travel and what you enjoy." },
  { title: "Shape the route", description: "Work with our local team to choose your stops, stays and pace." },
  { title: "Take your trip", description: "Head out with the details arranged and local support along the way." },
];

function HomeHeroHeading() {
  const [visibleCharacters, setVisibleCharacters] = useState(0);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer;
    let characters = 0;
    let typing = true;

    const tick = () => {
      characters += typing ? 1 : -1;
      setVisibleCharacters(characters);

      let delay = typing ? 75 : 42;
      if (characters === heroTitleLength) {
        typing = false;
        delay = 1900;
      } else if (characters === 0) {
        typing = true;
        delay = 450;
      }
      timer = window.setTimeout(tick, delay);
    };

    const updateMotion = () => {
      window.clearTimeout(timer);
      characters = 0;
      typing = true;
      setVisibleCharacters(0);
      if (!reducedMotion.matches) timer = window.setTimeout(tick, 250);
    };

    updateMotion();
    reducedMotion.addEventListener("change", updateMotion);
    return () => {
      window.clearTimeout(timer);
      reducedMotion.removeEventListener("change", updateMotion);
    };
  }, []);

  const cursorOnFirstLine = visibleCharacters <= heroTitleLead.length;
  const accentCharacters = Math.max(0, visibleCharacters - heroTitleLead.length);

  return (
    <h1 className="home-feature-title" id="home-heading" aria-label={`${heroTitleLead} ${heroTitleAccent}`}>
      <span className="home-title-reserve" aria-hidden="true">{heroTitleLead}<br /><em>{heroTitleAccent}</em></span>
      <span className="home-title-typing" aria-hidden="true">
        {heroTitleLead.slice(0, visibleCharacters)}
        {cursorOnFirstLine && <span className="home-title-caret" />}
        <br />
        <em>{heroTitleAccent.slice(0, accentCharacters)}{!cursorOnFirstLine && <span className="home-title-caret" />}</em>
      </span>
    </h1>
  );
}

function PhotoCard({ item, to, label, detail, landscape = false }) {
  return (
    <Link className={`home-photo-card${landscape ? " home-photo-card-landscape" : ""}`} to={to}>
      <div className="home-card-media">
        <TravelPhoto image={item.image} srcSet={item.srcSet} alt={item.alt} sizes="(max-width: 600px) 46vw, (max-width: 1050px) 32vw, 320px" />
        {item.duration && <span className="home-card-duration">{item.duration}</span>}
        {landscape && <h3>{item.title}</h3>}
      </div>
      <div className="home-card-copy">
        {label && <span className="home-card-label">{label}</span>}
        {!landscape && <h3>{item.title}</h3>}
        <p>{detail}</p>
        {landscape && item.imageCaption !== item.title && <small>{item.imageCaption}</small>}
        <PromotionDisplay targetId={item.promotionId} />
      </div>
    </Link>
  );
}

function CollectionCards({ id, columns, marquee, loopDirection, paused, children }) {
  if (loopDirection) {
    return (
      <div
        className="home-card-grid home-card-loop"
        id={id}
        data-columns={columns}
        data-direction={loopDirection}
        data-paused={paused || undefined}
        style={{ "--home-loop-count": Children.count(children) }}
      >
        {Children.map(children, (child, index) => (
          <div className="home-card-loop-slide" style={{ "--home-loop-index": index }}>{child}</div>
        ))}
      </div>
    );
  }

  return (
    <div className={`home-card-grid${marquee ? " home-card-marquee" : ""}`} data-columns={columns}>
      {marquee ? (
        <div className="home-card-marquee-track">
          {[false, true].map((isDuplicate) => (
            <div
              className="home-card-marquee-group"
              key={isDuplicate ? "duplicate" : "original"}
              aria-hidden={isDuplicate || undefined}
              inert={isDuplicate || undefined}
            >
              {isDuplicate
                ? Children.map(children, (child, index) => cloneElement(child, { key: `duplicate-${index}` }))
                : children}
            </div>
          ))}
        </div>
      ) : children}
    </div>
  );
}

function Collection({ id, title, linkLabel, to, columns, tone, marquee = false, loopDirection, children }) {
  const [paused, setPaused] = useState(false);
  const gridId = `${id}-cards`;

  return (
    <section className="home-collection" id={id} data-tone={tone} aria-labelledby={`${id}-heading`}>
      <div className="home-layout">
        <div className="home-section-heading">
          <h2 id={`${id}-heading`}>{title}</h2>
          <div className="home-section-actions">
            {loopDirection && (
              <button className="home-section-link home-card-loop-toggle" type="button" aria-controls={gridId} onClick={() => setPaused((value) => !value)}>
                {paused ? "Resume cards" : "Pause cards"}
              </button>
            )}
            <Link className="home-section-link" to={to}>{linkLabel}</Link>
          </div>
        </div>
        <CollectionCards id={gridId} columns={columns} marquee={marquee} loopDirection={loopDirection} paused={paused}>{children}</CollectionCards>
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <div className="home-page">
      <section className="home-feature" aria-labelledby="home-heading">
        <div className="home-layout home-feature-copy">
          <p className="home-kicker">Eternal India · Tailor-made travel</p>
          <HomeHeroHeading />
          <p className="home-feature-description">Explore India, Nepal, Bhutan and Sri Lanka with local experts who plan each journey around you.</p>
          <div className="home-feature-actions">
            <a href="#home-destinations" className="home-action home-action-gold">Explore destinations</a>
            <Link to="/tours" className="home-action home-action-outline">Our journeys</Link>
          </div>
        </div>
        <figure className="home-feature-scene">
          <picture>
            <source media="(max-width: 760px)" srcSet={phoneHeroImage} />
            <img
              src={desktopHeroImage}
              alt="The ghats of Varanasi along the Ganges at sunset"
              decoding="async"
              fetchPriority="high"
            />
          </picture>
          <figcaption><Icon name="pin" size={16} /> Varanasi Ghats · Uttar Pradesh</figcaption>
        </figure>
      </section>

      <nav className="home-layout home-shortcuts" aria-label="Find your trip">
        {shortcuts.map(({ title, detail, icon, tone, to }) => (
          <Link className="home-shortcut" data-tone={tone} to={to} key={to}>
            <span className="home-shortcut-icon"><Icon name={icon} size={23} /></span>
            <span><strong>{title}</strong><span>{detail}</span></span>
          </Link>
        ))}
      </nav>

      <Collection id="home-destinations" title="Destinations in India" linkLabel="All destinations" to="/destinations-in-india" columns={4}>
        {destinationCards.map((item) => (
          <PhotoCard key={item.slug} item={item} to={destinationPath(item)} label={regionNames[item.region]} detail={item.places.slice(0, 2).join(" · ")} />
        ))}
      </Collection>

      <Collection id="home-packages" title="Tour packages" linkLabel="All tour packages" to="/tour-packages" columns={5} tone="sage" marquee>
        {tourPackages.map((item) => (
          <PhotoCard key={item.slug} item={item} to={packagePath(item)} detail={item.places.slice(0, 3).join(" · ")} />
        ))}
      </Collection>

      <Collection id="home-regions" title="Explore by region" linkLabel="All regions" to="/destinations-in-india" columns={5} loopDirection="right">
        {regions.map((item) => (
          <PhotoCard key={item.slug} item={item} to={regionPath(item)} detail={item.tagline} landscape />
        ))}
      </Collection>

      <Collection id="home-journeys" title="India & beyond" linkLabel="All India & beyond trips" to="/india" columns={4} loopDirection="left">
        {journeyCards.map((item) => (
          <PhotoCard key={item.slug} item={item} to={indiaPath(item)} label={item.country || "India"} detail={item.interests.slice(0, 2).join(" · ")} />
        ))}
      </Collection>

      <section className="home-layout home-company" aria-labelledby="home-company-heading">
        <div className="home-company-copy">
          <p className="home-kicker">About Eternal India</p>
          <h2 id="home-company-heading">Travel with a local team</h2>
          <p>For over a decade, our team has planned holidays across India, Sri Lanka, Nepal and Bhutan. Our local offices, guides and travel partners help choose the right stays, routes and experiences for your trip.</p>
          <div className="home-company-actions">
            <Link className="home-action home-action-gold" to="/about">About us</Link>
            <Link className="home-action home-action-outline" to="/contact">Talk to our team</Link>
          </div>
        </div>
        <ul className="home-support-grid">
          {travelSupport.map(({ icon, title, detail }) => (
            <li key={title}>
              <Icon name={icon} size={22} />
              <strong>{title}</strong>
              <span>{detail}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-layout home-information" aria-labelledby="home-benefits-heading">
        <div className="home-section-heading"><h2 id="home-benefits-heading">Why travel with us?</h2></div>
        <div className="home-card-grid" data-columns="4">
          {travelBenefits.map(({ icon, title, description }) => (
            <article className="home-info-card" key={title}>
              <span className="home-shortcut-icon"><Icon name={icon} size={22} /></span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="home-layout home-information" aria-labelledby="home-planning-heading">
        <div className="home-section-heading"><h2 id="home-planning-heading">How we plan your trip</h2></div>
        <ol className="home-card-grid home-steps">
          {planningSteps.map(({ title, description }, index) => (
            <li className="home-info-card" key={title}>
              <span className="home-shortcut-icon" aria-hidden="true">{index + 1}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ol>
      </section>

      <JourneyCTA />
    </div>
  );
}
