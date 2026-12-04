import TradeSwap from "@/components/trade/TradeSwap";
import { PREDICT_CATEGORY_IDS } from "@/components/predict/predictCategories";

export const dynamicParams = false;

export function generateStaticParams() {
  return PREDICT_CATEGORY_IDS.map((category) => ({ category }));
}

export default function TradePredictCategoryPage() {
  return <TradeSwap />;
}
