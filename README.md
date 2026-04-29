# Webscraper (Lead Generation Scraper)

A Playwright-based web scraper that searches Google Maps for local businesses (based on a specific niche and location) and extracts contact details for businesses that **do not have a website**.

## Features

- **Google Maps Scraping**: Automatically searches and scrolls through Google Maps results.
- **Website Filtering**: Skips businesses that already have a website linked on their Google Maps profile.
- **Data Extraction**: Collects the business name, phone number, address, rating, number of reviews, and social media links (Facebook, Instagram, Twitter, YouTube, LinkedIn).
- **Auto-Save & Resume**: Saves progress automatically. If stopped and restarted, it will resume scraping without duplicating previously found businesses.
- **Dual Output Formats**: Exports the extracted leads to both `.json` and `.csv` formats.

## Prerequisites

- [Node.js](https://nodejs.org/) installed
- Dependencies installed via npm:

```bash
npm install
```

## Usage

Run the scraper using Node.js, passing the **niche** and **location** as arguments.

```bash
node scraper.js "bridal boutique" "Mumbai"
```

- **Argument 1**: Niche / Business type (Default: `'bridal boutique'`)
- **Argument 2**: Location (Default: `'Mumbai'`)

## Output

The script will generate two files in the project directory named based on the search query:
- `results_<niche>_<location>.json`
- `results_<niche>_<location>.csv`

Example output files:
- `results_bridal_boutique_Mumbai.json`
- `results_bridal_boutique_Mumbai.csv`

## Configuration
- `MAX_RESULTS`: By default, the script stops after collecting 50 results. This can be adjusted inside `scraper.js`.
- `SCROLL_PAUSE_MS`: Defines the wait time while auto-scrolling to load more results.
