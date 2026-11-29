![Banner](./docs/images/banner.png)

## **Requirements**

1. [Node.js LTS or 18+](https://nodejs.org/en) 
2. [Visual Studio Code](https://code.visualstudio.com/)
3. [Astro extension for Visual Studio Code - **Optional**](https://marketplace.visualstudio.com/items?itemName=astro-build.astro-vscode)

## **Features**
1. Image optimization using Astro.
2. Content folder for images.
3. Retrieve itch.io games.

## **How To's**
### **How to run development server**
After installing the required tools and extensions from [Requirements Section](#requirements), you need to:
1. Open your project in Visual Studio Code.
2. Open terminal using CTRL + ` (or CMD for Mac)
3. Type `npm i` or `npm install` to install all dependencies. 
4. Once installing is complete, type `npm run dev` to run a dev server. 
5. ENJOY coding!

### **Create Custom Themes**

1. Head to the directory `src/styles/`
2. Open `themes.css` with your favorite IDE (or notepad if fancy)
3. You can follow some examples there to create your own but here's a better template for you to create your own:
```css
[data-theme="name-of-the-theme"] {
  --primary-color: #hexcode; /* rgb, hsl, normal name colors and all that are fine */
  --secondary-color: #hexcode; /* rgb, hsl, normal name colors and all that are fine */
  --text-color: #hexcode; /* rgb, hsl, normal name colors and all that are fine */
  --accent-color: #hexcode; /* rgb, hsl, normal name colors and all that are fine */
  --accent-color-hover: #hexcode; /* rgb, hsl, normal name colors and all that are fine */

  --font-accent: "Luckiest Guy", system-ui;
}
```
4. Once that's done, you can quickly push your project and GitHub actions will build your site.

<details>
<summary>
<b>How does this work automatically</b>
</summary>

There's a script called extractThemes.js inside **src/scripts/** and that helps to extract the data-theme value using RegEx from themes.css
</details>

### **How to add new artwork/images?**

Every piece is a folder in `src/assets/showcase/`, named by its ID (the number sets its order on the site):

```
src/assets/showcase/178/
  HERO.png     the finished piece (required)
  VECTOR.svg   its vector: plays "Draw out" in the viewer and gives exact palette colours (optional)
  1.png        work-in-progress shots, oldest first (optional)
  2.png
```

1. Export the piece into `src/assets/showcase/` as **number-name.png**, for example `178-my-picture.png`.
2. Run `npm run sync:artwork`. It moves the file into its folder as `178/HERO.png` and adds a blank entry for it in `src/data/artwork.json`, where its title, description, date and tags go. Exporting a piece again the same way replaces its `HERO.png`.
3. Add `VECTOR.svg` and WIP shots to the folder by hand. A piece with any of them gets a **Details** button in the viewer.


