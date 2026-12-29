/* global hexo */

'use strict';

const { join } = require('path');

const { listDir } = require('hexo-fs');
const sharp = require('sharp');

function difference(setA, setB) {
  const diff = new Set(setA);
  for (const elem of setB) {
    diff.delete(elem);
  }
  return diff;
}

async function validateTheme() {
  const errors = [];

  const themeData = hexo.locals.get('data').themes;
  const themes = new Set();
  for (const theme of themeData) {
    const name = theme.name.toLocaleLowerCase();
    themes.add(name);
  }

  const screenshotsPath = join(hexo.source_dir, 'themes/screenshots');
  let screenshots = await listDir(screenshotsPath);

  for (const filename of screenshots) {
    if (!filename.endsWith('.png')) {
      errors.push({ type: 'format', filename });
    }

    const screenshot = join(screenshotsPath, filename);

    const { width, height } = await sharp(screenshot).metadata();
    if (width !== 800 || height !== 500) {
      errors.push({ type: 'size', filename, width, height });
    }
  }

  screenshots = new Set(screenshots.map(name => name.replace('.png', '').toLocaleLowerCase()));

  const diffThemesScreenshots = difference(themes, screenshots);
  const diffScreenshotsThemes = difference(screenshots, themes);

  for (const name of diffThemesScreenshots) {
    errors.push({ type: 'missing', filename: name + '.png' });
  }
  for (const name of diffScreenshotsThemes) {
    errors.push({ type: 'extra', filename: name + '.png' });
  }

  return {
    path: 'validate_theme.json',
    data: JSON.stringify(errors)
  };
}

if (process.env.CI) hexo.extend.generator.register('validate_theme', validateTheme);
