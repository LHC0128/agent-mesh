/** Only the elected main composer replaces the host view. Keep the native draft
 * mounted in the hero; its missing bar leaves a 24px gap. The session slot has
 * inline display:contents, so hiding its empty flex area needs !important. */
export function hostLayoutCss(): string {
  const HOST_LAYOUT = `
[data-conversation-content] [data-conversation-scroll]:has(> [data-composer-seat] .am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)){justify-content:flex-start;overflow-y:hidden}
[data-conversation-content] [data-conversation-scroll] > [data-composer-seat]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)){position:relative;bottom:auto;flex:1 1 auto;min-height:0;margin-top:0;background:none}
[data-conversation-content] [data-conversation-scroll] > [data-composer-seat]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) .am-mesh:not(.am-mesh-blank):not(.am-mesh-pane){flex:1 1 auto;height:auto;min-height:0;margin-top:0;padding-top:12px;padding-bottom:0}
[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) [data-slot="conversation.session"]{display:none !important}
[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) [data-width-handle]{display:none !important}
[data-conversation-content]:has(.am-mesh-blank) [data-chain-overlay-fallback="conversation.composer"]{display:contents !important}
[data-conversation-content]:has(.am-mesh-blank) [data-slot="conversation.composer.bar"]{display:none !important}
[data-conversation-content][data-content-phase="hero"]:has(.am-mesh-blank) .am-mesh-blank{margin-top:-24px;padding-bottom:32px;width:min(calc(var(--dsh-composer-card-max-width,912px) + 2 * var(--dsh-composer-side-clearance,8px)),100%)}
`;
  return HOST_LAYOUT;
}
