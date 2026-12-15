<script lang="ts">
  import { Monitor, Moon, Sun } from 'lucide-svelte';
  import { setThemePreference, themePreference } from '#lib/theme';

  const choices = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ] as const;
</script>

<div class="theme" role="radiogroup" aria-label="Color theme">
  {#each choices as { value, label, icon: Icon } (value)}
    <label title={`${label} theme`}>
      <input
        type="radio"
        name="theme"
        {value}
        checked={$themePreference === value}
        onchange={() => setThemePreference(value)}
      />
      <Icon size={15} aria-hidden="true" />
      <span class="sr-only">{label}</span>
    </label>
  {/each}
</div>

<style>
  .theme {
    display: flex;
    padding: 2px;
    border-radius: 8px;
    background: var(--sunken);
  }
  label {
    position: relative;
    display: grid;
    place-items: center;
    width: 28px;
    height: 26px;
    border-radius: 6px;
    color: var(--ink-3);
    cursor: pointer;
  }
  label:hover {
    color: var(--ink);
  }
  label:has(:checked) {
    background: var(--surface);
    color: var(--ink);
  }
  label:has(:focus-visible) {
    outline: 2px solid var(--ink);
    outline-offset: 1px;
  }
  input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
</style>
