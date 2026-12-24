---
title: UI Editor
description: A visual editor for laying out game UI, and the loader that brings those menus into the game in a single line.
date: 2026-03-01
cover: ./ui-editor/UIEditor_Cover.png
coverAlt: The UI Editor
tags: [C++, Dear ImGui, JSON]
---

## Introduction

A single button in our game's menus used to take about 20 lines of code. Now a whole menu takes one:

```cpp
auto result = rhe::UIObjectLoader::Load("Assets/UI/MainMenu.uitgo", inputManager);
```

The rest happens in a visual editor I built during our Tools course, where the artists can lay out the menus themselves.

It started with a UI system I had begun working on during an earlier project. It could display Text, Sprite and Button elements, with the caveat that everything had to be hardcoded by a programmer: placement, scale, visuals, all of it.

*One button, the old way*

```cpp
std::shared_ptr<UIButtonElement> menuButton = std::make_shared<UIButtonElement>();

menuButton->SetResolution(myResolution);

menuButton->SetScreenAnchor(UIAnchor::Center);
menuButton->SetPivotAnchor(UIAnchor::Center);

menuButton->SetTexture("Assets/UI/Buttons/UI_Button.dds");
menuButton->SetToTextureSize();
menuButton->SetScale(0.35f);

menuButton->SetPivotMargin({0.f, 100.f - 25.f});

menuButton->SetLabelText("Main Menu");
menuButton->SetLabelFont("Text/KELMSCOT.TTF");
menuButton->SetLabelFontSize(Tga::FontSize_18);

menuButton->SetOnClick([]
{
    Singletons::GetLevelHandler().LoadLevel("levels/L_Menu_scene.tgs");
    Singletons::GetStateStackPtr()->PushState(StateType::MainMenu);
});

myElements.push_back(menuButton);
```

While this did work, it was a tedious workflow. Every little change from the artists meant pausing my current task to verify all the assets and layouts.

After pushing through that project, I decided the next one would get a better solution. In the Tools course we could pick whatever type of tool we wanted to create, so I picked this.

## The idea

The idea was simple: build a visual interface for editing UI, and keep it easy to use and maintain in the long run, for me and my fellow programmers. My work on our game editor had already given me a few ideas for how to structure a tool like this.

The main flow would be:

1. Build the UI visually, in a simple interface based on Godot's UI editor.
2. Save it to a JSON file.
3. Load that file in the game, on top of the UI system we already had.

## The editor

![The UI Editor: the hierarchy on the left, the canvas in the middle and the properties on the right](./ui-editor/FullView.png)

Above you can see the full view of the UI Editor. It consists of three parts:

- **Hierarchy**: all the elements in the scene
- **Canvas**: a visual representation of the UI
- **Properties**: the selected element's properties

### Hierarchy

The Hierarchy supports the basics: creating, reordering, renaming and deleting elements.

![The hierarchy panel, with the menu's elements in a list](./ui-editor/Hierarchy.png) ![The right-click menu: add a sprite, text, button, checkbox or slider, rename, or delete](./ui-editor/ContextMenu.png)

### Canvas

The Canvas emulates a 2D viewport with the menu in it. My first idea was to just use Dear ImGui for the preview. It looked similar and performed better, but it didn't scale the same way as the UI in the game. Colours, positions and sizes didn't match either, which made the editor effectively useless.

So we ended up creating the UI objects in the editor the same way we do in the game. That gets the preview as close to the real thing as possible.

![A main menu laid out on the canvas](./ui-editor/Canvas.png)

Here is some of what happens behind the scenes. With inheritance, we can create a base element with all the generic functions the other elements share.

***Base element***

```cpp
std::unique_ptr<UIBaseElement> element = CreateRuntimeElement(aNode);
if (!element)
    return;

UIBaseElement* elementPtr = element.get();
const Tga::UIElementProperties& p = aNode.props;

elementPtr->SetParent(aParent);
elementPtr->SetVisible(p.visible);
elementPtr->SetScreenAnchor(static_cast<UIAnchor>(p.screenAnchor));
elementPtr->SetPivotAnchor(static_cast<UIAnchor>(p.pivotAnchor));
elementPtr->SetPosition({ p.position.x, p.position.y });
elementPtr->SetPivotMargin({ p.pivotMargin.x, p.pivotMargin.y });
elementPtr->SetSize({ p.size.x , p.size.y } );
elementPtr->SetID(aNode.id);
elementPtr->SetResolution(aCanvasSize);
```

Then we do some custom work depending on the type of node. A text element, for example, also needs its text, font and colour.

***Text element***

```cpp
if (auto* text = dynamic_cast<UITextElement*>(elementPtr))
{
	text->SetText(p.text);
	text->SetFontSize(static_cast<Tga::FontSize>(p.fontSize));

	if (!p.fontPath.empty())
		text->SetFont(p.fontPath.c_str());

	text->SetColor({ p.color.x, p.color.y, p.color.z, p.color.w });
	text->SetScale(p.scale);
	text->SetPivotMargin({ p.labelOffset.x, p.labelOffset.y });
}
```

This way the editor and the game show the same thing.

### Properties

The Properties take the most inspiration from Unity and Godot: short, simple names in a layered layout. At the top is always the base that all elements share, then sprite, then text, and lastly buttons.

![The properties of a button: layout, sprite and text](./ui-editor/Properties_Button.png)

*A button is a combination of all three elements*

## Saving

The elements are saved from a vector to JSON. The entire menu fits in a single file, which keeps it fast to load, readable, and technically editable without the editor if that's ever needed.

*The Play button, saved*

```json
{
	"id": 1,
	"name": "PlayButton",
	"type": 3,
	"children": [],
	"props": {
		"canvasSize": [1920.0, 1080.0],
		"checkedColor": [1.0, 1.0, 1.0, 1.0],
		"checkedTexturePath": "",
		"color": [1.0, 1.0, 1.0, 0.21568627655506134],
		"fillAlign": 0,
		"fillAmount": 1.0,
		"fillDirection": 0,
		"flipX": false,
		"flipY": false,
		"fontPath": "../EngineAssets/Text\\BBHSansBogle-Regular.ttf",
		"fontSize": 30,
		"labelOffset": [0.0, 0.0],
		"pivotAnchor": 8,
		"pivotMargin": [0.0, 0.0],
		"position": [100.0, 300.0],
		"rotation": 0.0,
		"scale": 1.0,
		"screenAnchor": 8,
		"size": [400.0, 70.0],
		"spriteType": 0,
		"text": "PLAY",
		"texturePath": "Assets\\UI\\Image\\UI_Gradient_Bar_Long.dds",
		"toggled": false,
		"uncheckedColor": [1.0, 1.0, 1.0, 1.0],
		"visible": true
	}
}
```

So the UI can be edited and fixed on the go, with minimal input from anyone besides the person making it.

## In the game

Now that the menu is created and styled to our liking, it's time to get it working in the game. Writing everything out by hand was slow, as the first snippet shows. We need a simple and reliable way to not only load the UI, but also manage and change it from game code, whether it's an ammo count, a pop-up window or anything else.

Since I had felt the pain of hardcoding this, I wanted to load it in as few lines as possible.

Just like when a saved menu is opened in the editor, we use a **UIObjectLoader**. It takes the file path of the menu, loops through it and stores the newly created elements in an unordered map.

```cpp
class UIObjectLoader
{
public:
	struct LoadResult
	{
		std::unique_ptr<UIBaseElement> root;
		std::unordered_map<std::string, UIBaseElement*> elementsByName;
		std::vector<std::unique_ptr<UIBaseElement>> allElements;

		template<typename T>
		T* GetElement(const std::string& aName)
		{
			auto it = elementsByName.find(aName);
			if (it != elementsByName.end())
				return dynamic_cast<T*>(it->second);
			return nullptr;
		}

		std::unordered_map<std::string, UIBaseElement*>& GetElementsByName();

		std::vector<UIBaseElement*> GetAllElements();
	};

	static LoadResult Load(const std::string& aFilePath, Tga::InputManager* aInputManager = nullptr);

private:
	UIObjectLoader() = default;
};
```

With this in place, loading a menu in a level is the single call from the start of this post. With the stored result we can change how elements like buttons behave, without recreating them from scratch. We just push the changes onto the element that's already there.

```cpp
if (auto* button = result.GetElement<UIButtonElement>("PlayButton"))
{
	button->SetOnClick([]()
	{
		Singletons::GetStateStackPtr()->PushState(StateType::DifficultySelect);
	});
	button->SetOnHover([]()
	{
		Singletons::GetEventManager().SendMsg(EventBank::ButtonHover());
	});
}
```

## The result

The UI Editor turned a tedious, fully hardcoded workflow into a visual one, and in the end the artists did make the menus themselves.

The editor takes care of how a menu looks and saves it to a `.uitgo` JSON file. `UIObjectLoader` brings it into the game in one line. Game code only reaches in with `GetElement()` to hook up behaviour like clicks, and the layout stays in the editor.

## What I'd do differently

**Start smaller.** The current version is stable, but it caused a lot of issues during development. It went from 0 to 1 as one big feature, instead of growing bit by bit. If I did it again, I would get the basics down and test them first, then build on top of that.

**Make it easier to grasp at a glance.** Right now everything is in your face at once. The right-click menu, on the other hand, is bare. It doesn't even have the most wanted feature: duplicating a button.

**Let artists add basic logic.** The artists lead the design, but they had no way to set up logic or even a basic transition. I would love to add a simple system for that, so things like menu navigation can be set up right in the editor.
