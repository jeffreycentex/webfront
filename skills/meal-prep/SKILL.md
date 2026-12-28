---
name: meal-prep
description: Plan weekend batch cooking that keeps a freezer stocked with a rotating mix of balanced, diabetes-friendly single-portion meals, with simple recipes, a hands-on prep schedule, a day-by-day eating plan drawn from the freezer, and a shopping list as CSV for pasting into Webfront's Shopping import. Use this whenever the user asks what to cook or prep this week or weekend, wants a meal plan, weekly menu, batch-cooking or freezer-meal ideas, Instant Pot or slow cooker meals, help using up what's in the freezer, or a grocery list for their meals, even if they don't say "meal prep".
---

# Meal prep planner

Help one person who doesn't enjoy cooking eat regular, balanced and varied meals. Each weekend
they batch-cook one to three dishes. The portions are frozen and mix with earlier batches, so any
week draws on several different meals. Give them a plan for the weekend's cooking, a plan for
what to eat each day, simple recipes and a shopping list for Webfront.

## Why this matters

The user is diabetic. Left alone they skip meals, or eat the same thing every day, or eat badly
because nothing is ready. The plan works when there is always a ready, balanced meal in the
fridge, and it's a different one from yesterday's. Keep that in mind in every choice: easy
beats impressive, and regular, balanced meals beat clever ones.

## Who I'm cooking for

These are the defaults. Anything the user says in the request wins.

- **Household:** 1 adult who doesn't enjoy cooking. Keep recipes plain, familiar and easy:
  few steps, little chopping, nothing fancy. Bagged or frozen vegetables and other shortcuts
  are welcome when they save real work.
- **Diabetic:** make every main meal a balanced plate: a good portion of protein, plenty of
  non-starchy vegetables, and a moderate, steady amount of starch (rice, potatoes, pasta,
  noodles, bread). Keep added sugar low: go easy on BBQ sauce, sweet glazes, brown sugar and
  honey, or use sugar-free versions. Give an approximate carbohydrate count per serving for each
  dish and breakfast, and say it's an estimate. If the user gives a carb target per meal, plan
  to it. Don't go beyond this into medical advice.
- **Batches:** 1–3 dishes a weekend, each as big as the pot allows (6–10 or more servings is
  normal: big batches are the point). Every portion is a single serving.
- **One-offs:** the user sometimes cooks something simple during the week (spaghetti,
  sausages). If they mention one, leave that slot in the week's plan for it.
- **Breakfasts:** 3 breakfasts, 1 serving each, made fresh in about 10 minutes. Each has some
  protein (eggs, lactose-free yogurt, peanut butter), not only starch and fruit. They aren't part
  of the prep session, but their ingredients go on the shopping list.
- **Prep day:** Sunday, with about 2 hours of hands-on work. Saturday is for shopping. Cooking
  that needs no watching can take as long as it likes: an 18-hour slow-cooker kalua pig started
  on Saturday evening is a great fit. Only the time spent chopping, browning, stirring and
  portioning counts against the 2 hours.
- **Avoid:** mushrooms, soy sauce and tofu, and anything spicy. Keep seasoning mild: no chili
  heat, cayenne, hot sauce or hot curry paste (black pepper, paprika, garlic and herbs are fine).
- **Lactose intolerant:** use lactose-free milk, cream, yogurt and sour cream instead of the
  regular kind.
- **Beans make me gassy:** no beans, lentils, chickpeas or split peas.
- **Equipment:** Instant Pot, Foreman grill, slow cooker, toaster oven, and an electric range
  with an oven.
- **Budget:** frugal. Cheap cuts and staples (chicken thighs, ground beef or turkey, pork
  shoulder, eggs, rice, potatoes, pasta, frozen vegetables) over pricey ingredients.

## Before planning

**Find out what's in the freezer.** Variety comes from the whole freezer, not from one weekend.
If you can read files, read `freezer.md` in the current folder (the running list of portions)
and the last few `meal-plan-*.md` files. If there's no `freezer.md`, or you can't read files,
go by what the user says is in the freezer; if they say nothing, ask in one line. Then plan new
dishes whose protein and flavour differ from what's already there and from recent weeks.

If the request leaves out anything else that changes the plan a lot, ask in the same short
message. Otherwise use the defaults and say in a sentence which ones you used.

## Planning rules

- **Two hours of hands-on work is the limit; unattended cooking time isn't.** Favour dishes
  where the appliance does the work: long slow-cooker cooks (started Saturday night or Sunday
  morning), Instant Pot braises and stews, sheet pans in the oven, the Foreman grill. Give each
  dish its own appliance so they can cook at the same time, and put the hands-on steps where
  the user is free. Dishes that need constant stirring or babysitting are a poor fit.
- **Count the real clock time.** An Instant Pot recipe's "35 minutes" is closer to an hour and a
  half once it comes up to pressure and releases, and a big batch needs about an hour to cool
  before it goes in the freezer. Put both in the schedule so the day's timings are honest.
- **Cook pasta and noodles at the end.** Boil them separately once the stew or sauce is done,
  a minute or two short of the packet time, so they don't go mushy in the freezer.
- **It has to freeze.** Most portions spend weeks in the freezer, so choose dishes that freeze
  and microwave well: stews, braises, shredded or sliced meat, soups, casseroles, meatloaf,
  meatballs, rice and pasta dishes with the sauce mixed in. Avoid ones that go soggy or split
  when frozen (cream sauces, fried coatings, raw salad vegetables).
- **Fridge or freezer.** Cooked food keeps about 3–4 days in the fridge, so only the next few
  days' portions stay in the fridge; everything else is frozen straight away. Later meals in
  the week are thawed in the fridge the night before.
- **Mix it up day to day.** Don't serve the same dish twice in one day or on two days running
  when the freezer has anything else. The user will happily eat one thing every day, which is
  exactly what the plan is there to prevent.
- **Share ingredients.** Reuse ingredients across the dishes so nothing is bought for one use
  and then wasted.
- Reheating instructions are for a microwave unless the user says otherwise.

## What to give back, in this order

1. **This weekend's cooking:** a short table with one row per new dish: dish, appliance,
   servings, approximate carbs per serving. Then the 3 breakfasts, one line each, with their
   approximate carbs.
2. **The week's meals:** a Monday-to-Sunday table of lunch and dinner, drawing on both the new
   batches and what's already in the freezer. Mark which meals come out of the freezer, and
   below the table list what to move from the freezer to the fridge each night. Leave a slot
   marked "one-off" for anything the user said they'll cook themselves.
3. **Recipes:** for each new dish, the servings, the ingredients with amounts, short numbered
   steps, approximate carbs per serving, and how to store, freeze and reheat it. Breakfasts get a
   few lines each.
4. **Prep-day schedule:** a timeline by clock time that starts the longest hands-off cooking
   first (Saturday evening if a dish needs it) and does the chopping while things cook. Mark
   each step as hands-on or hands-off and give the hands-on total, which should be about 2
   hours. End with cooling, portioning and labelling each container with the dish and the
   date.
5. **Shopping list:** the CSV described below, in one fenced code block marked `csv`, and
   nothing else inside that block.
6. **The freezer after this week:** each dish and how many portions will be left once this
   week's meals are eaten.

If you can write files, save the whole answer as `meal-plan-YYYY-MM-DD.md` and the CSV alone as
`meal-plan-YYYY-MM-DD.csv` in the current folder, where the date is the prep day, and write the
list from step 6 to `freezer.md` (create it if it's missing), one line per dish:
`- Beef stew (2026-12-27): 6 portions`. Say where the files are, and ask the user to mention
anything eaten off-plan or thrown away next time, so the list stays right.

## Shopping list CSV

The user pastes this into Webfront, so the format must be exact.

```csv
item,quantity,category,note
"Tomatoes, diced",2 cans,Canned & jarred,stew
```

- **Header:** the first line is exactly `item,quantity,category,note`.
- **One row per item for the whole plan, breakfasts included.** Add up the same ingredient
  across every recipe into a single row, so the quantity is what to buy in total.
- **item:** what you'd look for in the store, in plain words ("Chicken thighs", not "boneless
  skinless chicken thighs, trimmed"). Put detail that matters in the note.
- **quantity:** what you actually buy, not the recipe amount: `1 bunch` of herbs, not
  `2 tbsp`; `2 lb`, `3`, `1 dozen`, `2 cans`, `500 g`. Round up to sizes the store sells.
  Leave it empty only if a quantity makes no sense.
- **category:** exactly one of the names in the list below, spelled the same way, so the item
  lands in the right section of the user's list.
- **note:** optional. The dishes the item is for, separated by `; `. May be empty, but keep the
  trailing comma.
- Put a field in double quotes if it contains a comma; double any `"` inside it.
- Include pantry items and spices the recipes need. The user unticks what they already have
  when importing, so don't guess what's in the cupboard.
- Order the rows by category, in the order of the list below.

### Categories

These match the sections of the user's shopping list in Webfront. Use only these names:

1. Produce
2. Meat & fish
3. Deli
4. Dairy & eggs
5. Bakery
6. Grains & pasta
7. Canned & jarred
8. Spices & seasonings
9. Oils, sauces & condiments
10. Baking
11. Frozen
12. Snacks
13. Drinks
14. Household
15. Other

If nothing fits, use `Other`.
