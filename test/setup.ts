// Tests never reach the live web search (pit.world). The websearch tests stub fetch themselves.
process.env.WEB_SEARCH_DISABLED ??= "1";
