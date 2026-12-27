import { useCarChoices } from "@addon/source/packages/frontend/src/lib/digitalScale.js";
import { useScaleLabels } from "@addon/source/packages/frontend/src/components/DigitalScale.jsx";
import BaseSelect from "@base";
import { GalleryButton } from "@addon/source/packages/frontend/src/components/CarGallery.jsx";

export default function CarSelect({ className = "", cars, ...rest }) {
  const choices = useCarChoices(cars);
  const [, , otherScale] = useScaleLabels();
  const outside = rest.value && !choices.some((c) => c.id === rest.value);
  const props = { ...rest, cars: choices };
  // Keep the saved ID clearable without offering the other scale as a choice.
  if (outside)
    props.cars = [{ id: rest.value, brand: otherScale, model: "" }, ...choices];
  if (!props.describe) return <BaseSelect {...props} className={className} />;
  return (
    <div className={`flex min-w-0 items-center gap-1 ${className}`}>
      <BaseSelect {...props} className="flex-1" />
      <GalleryButton
        cars={choices}
        value={props.value}
        choose={props.onChange}
        label={props.label}
        describe={props.describe}
      />
    </div>
  );
}
