// YPaseo fork: see YPASEO.md. The last step on web: the element that would fetch a picture, and the
// placeholder in the middle of a text.
import {
  forwardRef,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Text } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useOpenLinkMenu } from "@/components/markdown/link-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { heldPictureCopyData } from "./held-picture";
import { heldPictureLabel, heldPictureUrl, PICTURE_TEXT, type HeldPicture } from "./remote-picture";
import { loadPicture } from "./settings";
import { ShownPicturesContext } from "./use-remote-pictures";

/** Draws only what may load. Anything else, however it was spelled, stays its alt text. */
export function GatedPicture(props: ComponentProps<"img">) {
  const { allowed } = useContext(ShownPicturesContext);
  const { src = "", alt } = props;
  const mayLoad = allowed === "any" || allowed.has(src) || /^(?:data|blob):/i.test(src);
  if (!mayLoad) return <span data-testid="refused-picture">{alt}</span>;
  // The referrer would tell the picture's site where the reader has YPaseo open.
  return <img {...props} alt={alt} referrerPolicy="no-referrer" />;
}

/** `children` is what stands there when an agent wrote such a link itself. */
export function HeldPictureLink({ id, children }: { id: string; children: ReactNode }) {
  const held = useContext(ShownPicturesContext).held.get(id);
  return held ? <PictureButton held={held} /> : children;
}

function PictureButton({ held }: { held: HeldPicture }) {
  const { address, failed, id } = held;
  const label = heldPictureLabel(held);
  const openMenu = useOpenLinkMenu();
  const [hovered, setHovered] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  // It can stand inside something that is pressed too, such as an answer to choose.
  const press = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      loadPicture(address);
    },
    [address],
  );
  const pressRight = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      openMenu?.({ url: heldPictureUrl(id) }, { x: event.pageX, y: event.pageY });
    },
    [openMenu, id],
  );
  const copy = useMemo(() => heldPictureCopyData(held), [held]);
  return (
    <Tooltip delayDuration={400}>
      <TooltipTrigger asChild>
        <ButtonSpan>
          <button
            type="button"
            data-testid="held-picture"
            data-ypaseo-hint="media"
            data-paseo-markdown-tag={copy.paseoMarkdownTag}
            data-paseo-markdown-src={copy.paseoMarkdownSrc}
            data-paseo-markdown-alt={copy.paseoMarkdownAlt}
            aria-label={`${label}. ${failed ? PICTURE_TEXT.retry : PICTURE_TEXT.tap}`}
            aria-description={address}
            onClick={press}
            onContextMenu={pressRight}
            onMouseEnter={enter}
            onMouseLeave={leave}
            style={hovered ? HOVERED_STYLE : BUTTON_STYLE}
          >
            🖼&nbsp;{label}
          </button>
        </ButtonSpan>
      </TooltipTrigger>
      <TooltipContent side="top" align="start" maxWidth={520}>
        <Text selectable={false} style={styles.address} testID="held-picture-address">
          {address}
        </Text>
      </TooltipContent>
    </Tooltip>
  );
}

// TooltipTrigger also supplies native handlers; only these belong on a DOM element.
const ButtonSpan = forwardRef<HTMLSpanElement, ComponentProps<"span">>(function ButtonSpan(
  { children, onMouseEnter, onMouseLeave, onFocus, onBlur },
  ref,
) {
  return (
    <span
      ref={ref}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {children}
    </span>
  );
});

const BUTTON_STYLE = {
  maxWidth: "100%",
  margin: 0,
  padding: "1px 6px",
  border: "1px dashed var(--colors-border)",
  borderRadius: 6,
  background: "none",
  color: "var(--colors-accent-bright)",
  font: "inherit",
  textAlign: "start",
  overflowWrap: "anywhere",
  cursor: "pointer",
} as const;
const HOVERED_STYLE = { ...BUTTON_STYLE, background: "var(--colors-surface2)" } as const;

const styles = StyleSheet.create((theme) => ({
  address: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
  },
}));
