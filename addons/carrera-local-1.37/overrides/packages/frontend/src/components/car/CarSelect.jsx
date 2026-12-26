import BaseSelect from "@base";
import { GalleryButton } from "@addon/source/packages/frontend/src/components/CarGallery.jsx";

export default function CarSelect({ className = "", ...props }) {
  if (!props.describe) return <BaseSelect {...props} className={className} />;
  return (
    <div className={`flex min-w-0 items-center gap-1 ${className}`}>
      <BaseSelect {...props} className="flex-1" />
      <GalleryButton
        cars={props.cars}
        value={props.value}
        choose={props.onChange}
        label={props.label}
        describe={props.describe}
      />
    </div>
  );
}
