import circleFilled from "@fluentui/svg-icons/icons/circle_24_filled.svg?raw";
import circleRegular from "@fluentui/svg-icons/icons/circle_24_regular.svg?raw";
import diamondFilled from "@fluentui/svg-icons/icons/diamond_24_filled.svg?raw";
import diamondRegular from "@fluentui/svg-icons/icons/diamond_24_regular.svg?raw";
import rectangleLandscapeFilled from "@fluentui/svg-icons/icons/rectangle_landscape_24_filled.svg?raw";
import rectangleLandscapeRegular from "@fluentui/svg-icons/icons/rectangle_landscape_24_regular.svg?raw";
import eraser from "@fluentui/svg-icons/icons/eraser_24_regular.svg?raw";
import textFont from "@fluentui/svg-icons/icons/text_font_24_regular.svg?raw";

export { eraser, textFont };
export const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

export const shapeIcons = {
  rectangle: { regular: rectangleLandscapeRegular, filled: rectangleLandscapeFilled },
  ellipse: { regular: circleRegular, filled: circleFilled },
  diamond: { regular: diamondRegular, filled: diamondFilled },
};

// Original Microsoft Fluent UI System Icons (MIT), Edit 24 Color.
export const pencilPaths = {
  body: "M3.5874 15.3532L14.6459 4.29346L19.7066 9.35412L8.64828 20.4136L4.70363 19.2976L3.5874 15.3532Z",
  tip: "M3.94103 14.9995C3.5347 15.4059 3.2491 15.917 3.116 16.4761L2.02041 21.0775C1.96009 21.3309 2.03552 21.5974 2.21968 21.7816C2.40385 21.9657 2.67037 22.0412 2.92373 21.9808L7.52498 20.8853C8.08418 20.7522 8.59546 20.4664 9.00191 20.0599C9.00191 20.0599 7.17792 19.6504 5.76436 18.2368C4.34949 16.822 3.94103 14.9995 3.94103 14.9995Z",
  end: "M20.9518 3.0481C19.5543 1.65058 17.2884 1.65064 15.891 3.04825L13.5852 5.35413L18.6459 10.4148L20.9519 8.10861C22.3493 6.71112 22.3492 4.4455 20.9518 3.0481Z",
  band: "M12.7798 6.16065L14.9007 4.03857C14.9007 4.03857 15.3096 5.86171 16.7239 7.27601C18.138 8.69014 19.9613 9.09923 19.9613 9.09923L17.8407 11.2211C17.8407 11.2211 16.0167 10.8115 14.6031 9.39797C13.1882 7.98308 12.7798 6.16065 12.7798 6.16065Z",
};

// Original Microsoft Fluent UI System Icons (MIT), Highlight 24 Regular.
export const highlighterPaths = {
  body: "M20.26 2c.38 0 .7.29.74.65v4.6c0 1.16-.87 2.11-2 2.24v2.26c0 1.19-.92 2.16-2.1 2.24h-.4v2.8c0 .81-.44 1.56-1.14 1.96l-.15.08-6.64 3.1a.75.75 0 0 1-1.06-.58V14h-.26c-1.2 0-2.17-.93-2.24-2.1L5 11.75V9.49A2.25 2.25 0 0 1 3 7.4V2.75a.75.75 0 0 1 1.5-.1v4.6c0 .38.28.7.65.74l.1.01h13.5c.38 0 .7-.28.75-.65v-4.6c0-.41.34-.75.76-.75",
  tip: "M15 14H9v6.07l5.57-2.6c.23-.11.39-.33.42-.57l.01-.11z",
  band: "M17.5 9.5h-11v2.25c0 .38.28.69.65.74h9.6c.38 0 .7-.28.75-.64V9.5",
};
