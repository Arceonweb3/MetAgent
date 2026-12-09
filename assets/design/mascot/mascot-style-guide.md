# MetAgent Mascot — Character & Visual Style Guide

This guide defines the **character design**, **Coarse Xerox / Bitmap Stipple Print** art direction, **brand colour plates**, and **silhouette-aware point grid** for MetAgent illustrations. It is intentionally pose- and scene-agnostic so any new artwork can stay visually consistent.

---

## 1. Character Design

**Core concept:** A lean, athletic human body wearing dark streetwear with the **MetAgent robot helmet** swapped seamlessly onto the head.

### MetAgent Helmet Head
Derived from `assets/design/metagent_logo.png`:
- **Form:** Smooth, rounded pillow-cube helmet with soft, continuous surfaces — no mechanical seams, screws, panel lines, vents, or cables.
- **Antenna:** Single small round orb on a short stem centered at the crown. Coloured in vibrant Solar Orange (`#FC880B`); matte/satin, never glowing.
- **Ears:** Upright rounded pill pods flanking both sides of the helmet.
- **Visor:** Deep dark recessed stadium screen (`#100A1F` / `#0B0816`) kept genuinely dark so glowing expressions read clearly at small sizes.
- **Eyes:** Thick, rounded, glowing Warm Peach (`#FFC08A`) geometric symbols (e.g., happy `∩ ∩` arcs or simple expressive shapes). No mouth; no floating signal dashes outside the ears.
- **Helmet gradient:** Vibrant Solar Orange (`#FC880B`) across the antenna and crown, transitioning through Coral Flame (`#F9672E`) into Electric Magenta (`#DD339E`) along the lower jaw.

### Human Body & Streetwear
- **Anatomy:** Realistic, lean athletic human proportions and natural 5-finger hands (never stubby toy limbs or robotic joints).
- **Wardrobe:** Dark streetwear that holds crisp fabric folds and dramatic rim highlights:
  - Open unzipped dark athletic hoodie or lightweight jacket.
  - Dark fitted tee with the glowing diagonal MetAgent/Meteora chest bars (`#FFC08A` → `#DD339E`).
  - Dark athletic shorts layered over slim compression tights.
  - Clean, trademark-free high-top sneakers.

---

## 2. Visual Art Style: Coarse Xerox / Bitmap Stipple Print

The look is **non-photographic** and **non-comic-lineart**. Lighting, fabric folds, and anatomy originate from dramatic photographic form, then all smooth gradients, natural skin tones, and cloth greys are stripped out and replaced with **crisp, coarse stochastic bitmap stipple ink** in MetAgent's brand palette.

### Rendering Rules
- **No photographic shading or smooth gradients:** Tone transitions break apart strictly through tactile, irregular **coarse bitmap stipple grain** (blended `2 px` + `3 px` blue-noise-shaped grain clusters at `1024 × 1280` master resolution — coarse enough to stay visibly grainy and print-like at `400 px` display width, never fine digital camera noise).
- **No comic outlines:** Zero uniform black cartoon ink outlines or cel-shaded borders. Forms emerge from high-contrast chiaroscuro where deep shadows crush straight into solid `#100A1F` and lit planes sculpt the body in stippled colour.
- **Shadow lift with protected visor:** Before stipple thresholding, dark garments combine luminance and chroma energy (`0.62 × luma + 0.38 × max_rgb`) with a shadow-lifting gamma (`^0.62`) and gentle local contrast boost so dark fabrics read as rich Ultraviolet/Magenta stipple structure rather than vanishing into black. The dark visor recess is masked back down (`×0.16`) to preserve deep contrast behind the glowing eyes.
- **No muddy skin or grey tones:** Every lit pixel maps strictly onto the brand ink plates below.

### Brand Ink Plates & Colour Palette

| Role | Name | Hex | Usage |
|---|---|---|---|
| Ground & shadows | Deep Midnight Violet | `#100A1F` | Flat canvas background, crushed shadows, dark visor recess |
| Cool base plate | Ultraviolet | `#C30FEF` | Deep fabric stipple, legs, sneakers, shadow transitions |
| Cool midtone plate | Hyper Fuchsia | `#D315E3` | Hoodie folds, shorts, body midtone stipple |
| Transition plate | Electric Magenta | `#DD339E` | Lower helmet jaw, upper garment rims, mid-aura dots |
| Warm mid-highlight | Coral Flame | `#F9672E` | Cheek curve, sleeve and jacket highlights |
| Primary warm plate | Solar Orange | `#FC880B` | Helmet crown, antenna, key-lit edges, bright warm planes |
| Glow & peak accent | Warm Peach | `#FFC08A` | Glowing visor eyes, glowing chest bars, tightest peak highlights |

- **Helmet colour discipline:** Keep the helmet crown rich, saturated Solar Orange (`#FC880B`); reserve Warm Peach (`#FFC08A`) strictly for the glowing eyes, chest bars, and tiny specular tips so the helmet never washes out to pastel peach.

---

## 3. Point Grid Style (Silhouette-Aware Aura Grid)

A regular dot grid ties the graphic print into the flat `#100A1F` canvas without looking like a generic uniform overlay:

- **Lattice:** Orthogonal **`11 px`** round-dot spacing at `1×` logical scale (`22 px` at `2×` Retina).
- **Silhouette-driven density:** Dot visibility follows a multi-scale blur distance field (`14 px`, `34 px`, `62 px`) radiating organically around the character silhouette, plus an optional soft extension around any focal highlight area, fading smoothly to `0%` well inside canvas edges (`32–48 px` margin) and attenuating (`-58%`) behind UI text zones.
- **Halftone radius & opacity taper:**
  - Dot radius scales smoothly from **`0.45 px`** at outer fade to **`1.35 px`** in the core aura.
  - Opacity scales from `6%` outer edge to **`36%` max**, composited with `screen` blending.
- **Highlight-safe weave:**
  - Over `#100A1F` background and dark clothing shadows, dots remain unbroken so the dark silhouette integrates seamlessly into the background.
  - Over bright orange/magenta/peach stipple planes, dots attenuate (`-62%` opacity, `-32%` radius) so bright areas never look dusty or dirty.
  - Over the glowing visor eyes, dots attenuate by `92%` to keep expressions razor-sharp.
- **Brand-harmonized vertical dot colour ramp:**
  - Top warm accent: Warm Peach `#FFC08A`
  - Upper aura (helmet / top highlights): Solar-Coral `#FB8038`
  - Mid aura (torso / hoodie): Orchid-Magenta `#D966E8`
  - Lower aura (legs / base): Soft Lavender `#A78BFA`

---

## 4. Technical Export Standard

- **Format:** `2×` Retina WebP (`q=90`), exact `#100A1F` flat ground, target `~40–65 KB`.
- **Runtime directory:** `assets/icons/mascot/` (bundled automatically by `scripts/build.js` and `scripts/package.js`).

---

## 5. Style Do / Don't Checklist

**Do**
- Real lean athletic human proportions & dark streetwear paired with the smooth MetAgent helmet head
- Tactile, coarse Xerox/bitmap stipple grain (`2–3 px` print clusters) over crushed `#100A1F` shadows
- Strictly saturated MetAgent brand inks (`#FC880B`, `#F9672E`, `#DD339E`, `#D315E3`, `#C30FEF`, `#FFC08A`)
- Silhouette-aware, brand-tinted `11 px` point grid that weaves through dark shadows and steps back from bright highlights and eyes

**Don't**
- Smooth photographic shading, natural brown skin tones, or neutral grey cloth gradients
- Glossy 3D clay-toy robot proportions or thick black comic-book outlines
- Washed-out pastel/peach helmets or unshaped wall-to-wall dot grids
- Background gradients, floors, vignettes, or trademarked sneaker/apparel logos
