CREATE TABLE "HeroSlide" (
    "id" TEXT NOT NULL,
    "eyebrow" VARCHAR(80) NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "image" VARCHAR(2048) NOT NULL,
    "alt" VARCHAR(240) NOT NULL,
    "note" VARCHAR(120) NOT NULL,
    "subnote" VARCHAR(160) NOT NULL,
    "ctaLabel" VARCHAR(80) NOT NULL,
    "ctaHref" VARCHAR(40) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HeroSlide_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HeroSlide_ctaHref_check" CHECK ("ctaHref" IN ('#products', '#offers', '/products'))
);

CREATE INDEX "HeroSlide_isActive_sortOrder_idx" ON "HeroSlide"("isActive", "sortOrder");

INSERT INTO "HeroSlide" (
    "id", "eyebrow", "title", "description", "image", "alt", "note", "subnote",
    "ctaLabel", "ctaHref", "isActive", "sortOrder", "updatedAt"
) VALUES
(
    'hero-everyday',
    'THE EVERYDAY, ELEVATED',
    E'Good things.\nBetter living.',
    'Thoughtful finds for every corner of your life. Discover the pieces you’ll love, at prices that feel just right.',
    'https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=1200&q=85',
    'A curated collection of modern technology and lifestyle essentials',
    'Find your new favourite',
    'A little something for every day',
    'Discover the collection',
    '#products',
    true,
    0,
    CURRENT_TIMESTAMP
),
(
    'hero-good-stuff',
    'A LITTLE MORE LOVELY',
    E'Make room for\nthe good stuff.',
    'Well-chosen details make everyday routines feel special. Find something lovely for the spaces you call home.',
    'https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=1200&q=85',
    'Warm, considered details for a more comfortable home',
    'Thoughtful by design',
    'Made for your everyday',
    'Discover the collection',
    '#products',
    true,
    1,
    CURRENT_TIMESTAMP
),
(
    'hero-favourite',
    'GOOD THINGS, CHOSEN WELL',
    E'Find your next\neveryday favourite.',
    'Explore dependable essentials, distinctive details and small upgrades that make every day feel a little better.',
    'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=85',
    'A timeless watch selected for everyday wear',
    'A good find, every time',
    'Curated with a little care',
    'Discover the collection',
    '#products',
    true,
    2,
    CURRENT_TIMESTAMP
);
