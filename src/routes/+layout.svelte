<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { initializeTheme } from '#lib/theme';

  let { children } = $props();
  onMount(initializeTheme);
</script>

{@render children()}
