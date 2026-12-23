import type { Metadata } from "next";
import { Runway } from "../../components/runway/Runway";

export const metadata: Metadata = {
  title: "Velaire — Spring Summer 2027",
  description: "Explore six looks from the Velaire Spring Summer 2027 runway.",
  robots: { index: false, follow: false },
};

const looks = [
  { name: "Satin trench dress", color: "Champagne", price: "$2,350" },
  { name: "Billow sleeve blouse", color: "Blush", price: "$860" },
  { name: "Tailored long coat", color: "Powder blue", price: "$2,640" },
  { name: "Rosette chiffon gown", color: "Ivory", price: "$3,180" },
  { name: "Sunburst pleated dress", color: "Sage", price: "$2,200" },
  { name: "Leather blazer", color: "Espresso", price: "$1,950" },
].map((piece, i) => ({
  ...piece,
  model: `/runway/look-${i + 1}.webp`,
  product: `/runway/piece-${i + 1}.webp`,
}));

/** 独立展示秀场交互，示例款式与价格不进入租户目录。 */
export default function RunwayPage() {
  return <Runway brand="Velaire" title="Spring Summer 2027" looks={looks}
    introduction="Silk catches the light. Pleats unfold with every step. Six looks in champagne, blush and soft summer tones." />;
}
