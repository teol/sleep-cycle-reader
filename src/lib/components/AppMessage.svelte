<script lang="ts">
  import { CheckCircle2, TriangleAlert } from 'lucide-svelte';
  import type { Snippet } from 'svelte';

  let {
    role,
    onhold,
    children,
  }: {
    role: 'alert' | 'status';
    onhold?: (held: boolean) => void;
    children: Snippet;
  } = $props();
</script>

<div
  class="message"
  class:danger={role === 'alert'}
  {role}
  onpointerenter={() => onhold?.(true)}
  onpointerleave={() => onhold?.(false)}
>
  {#if role === 'alert'}<TriangleAlert size={17} />{:else}<CheckCircle2 size={17} />{/if}
  {@render children()}
</div>

<style>
  .message {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 6px 8px 6px 16px;
    border-radius: 10px;
    background: var(--fill);
    box-shadow: var(--shadow);
    color: var(--on-fill);
    animation: rise 0.2s ease-out;
  }
  .message > :global(svg) {
    flex: none;
  }
  .message :global(:is(button, button:hover)) {
    color: inherit;
    background: none;
  }
  .message :global(.text-button) {
    flex: none;
  }
  .message.danger {
    background: var(--danger-soft);
    color: var(--ink);
  }
  .message.danger > :global(svg) {
    color: var(--danger);
  }
  @keyframes rise {
    from {
      transform: translateY(10px);
      opacity: 0;
    }
  }
</style>
