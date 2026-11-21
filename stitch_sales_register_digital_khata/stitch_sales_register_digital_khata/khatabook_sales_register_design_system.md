---
name: "Apex Ledger"
description: "A hybrid Shopify-Stripe inspired design system for high-velocity modern Sales Register & Digital Khata SaaS platforms."
---

## Overview

Apex Ledger pairs the utilitarian clarity, operational density, and workflow simplicity of **Shopify Admin** with the hyper-refined micro-details, elegant typography, tabular analytics, and crisp hairline aesthetics of **Stripe Dashboard**. Built specifically for retail and trading businesses, the system empowers merchants to seamlessly record daily billing, monitor cash-flow distribution, manage credit ledgers (Udhaar), track customer histories, and audit accounts with zero visual friction.

The visual direction centers on a crisp light theme with an architectural neutral foundation (`#F8FAFC` canvas, `#FFFFFF` cards, `#E2E8F0` hairline borders), grounded by a decisive `#2563EB` Royal Blue primary accent.

## Colors

The color palette reflects enterprise financial trustworthiness and high glanceability. Crisp neutral slate scales establish clear hierarchical surfaces, paired with precise status indicators for financial accounting.

- **Primary:** High-contrast royal blue (`#2563EB`) engineered for distinct call-to-actions, primary highlights, and active states.
- **Surface & Background:** Off-white slate canvas (`#F8FAFC`) with crisp pure white elevated cards (`#FFFFFF`) framed by precise slate borders (`#E2E8F0`).
- **Semantic Roles:** High contrast accessible financial alerts—Success (`#047857` deep emerald text on `#ECFDF5` tint), Warning (`#B45309` deep amber on `#FFFBEB`), Danger/Udhaar (`#B91C1C` deep crimson on `#FEF2F2`), Info (`#0369A1` deep sky on `#F0F9FF`), and Card/Indigo (`#4F46E5`).

```yaml
colors:
  primary: "#2563EB"
  primary-hover: "#1D4ED8"
  primary-subtle: "#EFF6FF"
  primary-dark: "#1E40AF"
  on-primary: "#FFFFFF"
  border: "#E2E8F0"
  border-subtle: "#F1F5F9"
  border-strong: "#CBD5E1"
  text-primary: "#0F172A"
  text-secondary: "#475569"
  text-muted: "#64748B"
  success: "#059669"
  success-dark: "#047857"
  success-subtle: "#ECFDF5"
  warning: "#D97706"
  warning-dark: "#B45309"
  warning-subtle: "#FFFBEB"
  danger: "#DC2626"
  danger-dark: "#B91C1C"
  danger-subtle: "#FEF2F2"
  info: "#0284C7"
  info-dark: "#0369A1"
  info-subtle: "#F0F9FF"
  card-purple: "#6366F1"
  card-purple-dark: "#4338CA"
  light:
    surface: "#FFFFFF"
    on-surface: "#0F172A"
    background: "#F8FAFC"
    on-background: "#0F172A"
```

## Typography

Typography is powered by Google Fonts' **Inter** for all UI, headings, and data elements, paired with **Fragment Mono** for tabular numbers, transaction IDs, invoice numbers, and financial amounts. Tracking is kept tight with optimal optical sizing.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.025em
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.01em
  body-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: -0.01em
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: -0.005em
  body-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0em
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: -0.005em
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0em
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.04em
  mono-md:
    fontFamily: "Fragment Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: -0.01em
  mono-sm:
    fontFamily: "Fragment Mono"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0em
```

## Layout & Spacing

Layout combines Shopify's ergonomic fixed-left administrative sidebar (240px width) with Stripe's expansive fluid grid content containers. A strict 4px/8px modular base scale ensures mathematical harmony across screen densities.

```yaml
spacing:
  2xs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 20px
  xl: 24px
  2xl: 32px
  3xl: 40px
  4xl: 48px
  sidebar: 240px
  header: 64px
```

## Elevation & Depth

In true Stripe/Shopify fashion, depth is achieved through ultra-subtle 1px hairline borders (`#E2E8F0`) paired with whisper-soft ambient multi-layered shadows (`0 1px 3px 0 rgba(15, 23, 42, 0.05)`). No heavy drop-shadows or saturated neon glows are permitted.

- **Flat/Subtle Base:** Cards sit flat against `#F8FAFC` background with crisp 1px borders.
- **Interactive Hover:** 1px borders shift to `#CBD5E1` with an elevated micro-shadow (`0 4px 6px -1px rgba(15, 23, 42, 0.07)`).
- **Overlays/Dropdowns:** High z-index popovers carry `0 10px 15px -3px rgba(15, 23, 42, 0.08)`.

## Shapes

Shapes utilize modern rounded rectangles designed for high-density SaaS efficiency:

```yaml
rounded:
  xs: 4px
  sm: 6px
  md: 8px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Micro-interactions are instantaneous, discreet, and functional. There are no distracting decorative looping animations or flashy transforms.

```yaml
motion:
  hover:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  tap:
    duration: 80ms
    delay: 0ms
    timingFunction: cubic-bezier(0.4, 0, 0.2, 1)
  dropdown:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.16, 1, 0.3, 1)
```

## Voice & Content Strategy

The voice is concise, reassuring, and commercially accurate.

- **Action Labels:** Action-driven verbs like "New Bill", "Record Payment", "Add Customer", "Collect Udhaar", "Export PDF".
- **Terminology:** Strict domain terms: "Bill" (not Invoice), "Customer" (not Client/Account), "Udhaar" (Credit/Outstanding dues), "Khata" (Customer ledger account).
- **Number Formats:** Currency formatted as Indian Rupee (e.g., ₹1,42,850.00), utilizing tabular figures (`tabular-nums`) with clear badge status indicators (`Settled`, `Pending`, `Udhaar Due`).

## Components

- [Button](components/button.html) — Action triggers across primary, outline, and icon variants.
- [Card](components/card.html) — Metric cards, action cards, and responsive ledger containers.
- [Table](components/table.html) — High-density financial and billing ledger tables.
- [Badge](components/badge.html) — Status indicators for payment settlements and credit alerts.
