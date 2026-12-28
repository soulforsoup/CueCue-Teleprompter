# Modified Teleprompter
A teleprompter that runs in your browser, with nothing to install: [soulforsoup.github.io/Modified-Teleprompter](https://soulforsoup.github.io/Modified-Teleprompter/)

This is a modified version of [Imaginary Teleprompter](https://github.com/ImaginarySense/Imaginary-Teleprompter) by Imaginary Sense Inc., modified since 28 December 2026. See the [changelog](CHANGELOG.txt) for what's different. It isn't made or endorsed by Imaginary Sense.

Hosting
-------------
It's a static website without a build step, so any web server or GitHub Pages can host this folder as it is. To try it on your computer, run `python3 -m http.server` in this folder and open http://localhost:8000.

Libraries
-------------
These are included in this repository, minified and unmodified. Their full source code is at the links.

* [TinyMCE](https://www.tiny.cloud/) 8.12.0, the text editor (GPL 2 or later), in `tinymce/`. [Source code](https://github.com/tinymce/tinymce/tree/8.12.0)
* [KaTeX](https://katex.org/) 0.19.4, for equations (MIT), in `katex/`. [Source code](https://github.com/KaTeX/KaTeX/tree/v0.19.4)
* [Mammoth](https://github.com/mwilliamson/mammoth.js) 1.13.1, to import Word documents (BSD 2-Clause), in `mammoth/`. [Source code](https://github.com/mwilliamson/mammoth.js/tree/1.13.1)

Offline use
-------------
`sw.js` keeps a copy of the site in the browser. It always tries the network first, so changes show up without having to increase a version. New files that are needed offline should be added to its list.

## Authors:
*  Javier Cordero <javier@imaginary.tech>
*  Victor Ortiz <va2ron1@imaginary.tech>

## Contributors:
*   Keyvan Pérez <keyvan.perez2@gmail.com>
*  Rafael Sierra <rafael.sierra2@upr.edu> 

## Copyright: 
Imaginary Sense Inc. & Contributors

## License: 
This software, including the modifications, is under the [GPL, version 3](LICENSE) or later, without any warranty. The images are under [CC BY 4.0](img/LICENSE).
  
