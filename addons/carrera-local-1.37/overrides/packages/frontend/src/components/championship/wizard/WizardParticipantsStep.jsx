import Base from "@base";
import { useCarChoices } from "@addon/source/packages/frontend/src/lib/digitalScale.js";

export default function ScaleChoices({ cars = [], ...props }) {
  const choices = useCarChoices(cars);
  return <Base {...props} cars={choices} />;
}
