<script lang="ts">
  import { SunMoon } from 'lucide-svelte';
  import { parseThemePreference, setThemePreference, themePreference } from '#lib/theme';
</script>

<label class="theme-toggle">
  <SunMoon size={15} aria-hidden="true" />
  <span class="sr-only">Color theme</span>
  <select
    value={$themePreference}
    onchange={(event) => setThemePreference(parseThemePreference(event.currentTarget.value))}
  >
    <option value="system">System</option>
    <option value="light">Light</option>
    <option value="dark">Dark</option>
  </select>
</label>

<style>
  .theme-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 0 9px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--violet);
    flex: none;
  }
  .theme-toggle:focus-within {
    border-color: var(--focus-ring);
  }
  select {
    min-width: 0;
    min-height: 34px;
    padding: 0 2px;
    border: 0;
    background: transparent;
    color: var(--ink);
    font-size: 11px;
    cursor: pointer;
  }
  option {
    background: var(--surface);
    color: var(--ink);
  }
  @media (max-width: 700px) {
    .theme-toggle {
      gap: 4px;
      padding: 0 7px;
      min-height: 34px;
    }
    select {
      font-size: 10px;
      min-height: 32px;
    }
  }
</style>
