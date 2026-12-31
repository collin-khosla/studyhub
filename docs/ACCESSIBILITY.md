# Accessibility

The target is WCAG 2.2 AA.

## What is checked automatically

- **axe** runs on every app, every Settings section, dialogs, menus, event details, the storage warnings and the phone layout, in light and dark (`e2e/quality.spec.ts`).
- **Every theme** (`e2e/themes.spec.ts`): axe on Home, Calendar, To-Do and Settings in all 11 light and dark versions, on Settings in high contrast for each family, and on every screen of the console.
- **Contrast by measurement.** The console compares every text, edge and subject color in each theme as the browser draws it, 4.5 to 1 for text and 3 to 1 for edges, or 7 to 1 for text in high contrast. `e2e/admin.spec.ts` fails if one falls short. A custom accent color is adjusted for readability but isn't part of this check.
- **Keyboard only** (`e2e/keyboard.spec.ts`): adding an event with a location, stepping through times, moving around the month with arrow keys, opening and closing details, focus staying inside dialogs and returning afterwards, and a visible focus ring on every stop in each app.
- **Layout** at phone, tablet, laptop and wide sizes without sideways scrolling, and reduced motion.

Automated checks find only some problems. During version 2 they passed while the Tab key could not get past a time field. The keyboard tests exist because of that.

## What is not covered

**No one has used StudyHub with a screen reader yet.** Names, roles and announcements are in place, but passing the checks above does not show that it is comfortable to use. Until the list below has been done, don't describe StudyHub as screen reader compatible.

In Safari, Tab skips buttons unless "Press Tab to highlight each item on a webpage" is on (Safari, Settings, Advanced). Option-Tab works without it.

## Known exceptions

- The blocks in To-Do's workload strip can be smaller than 24 by 24 pixels. Each task is listed below the strip at full size, which WCAG 2.5.8 allows.
- Dragging has another way to do the same thing: Reschedule in the details, edit the dates in the item, change them from its menu, or move files with Move to.

## VoiceOver checklist

Turn VoiceOver on with <kbd>⌘</kbd> <kbd>F5</kbd>. <kbd>VO</kbd> is <kbd>Control</kbd> <kbd>Option</kbd>. Use Safari, then repeat 1 to 6 on an iPhone.

1. **Home.** The heading, today's work and "Enter StudyHub" are read in a sensible order.
2. **Landmarks.** The rotor (<kbd>VO</kbd> <kbd>U</kbd>) lists the app dock, the main area and the open app by name.
3. **Add an appointment.** New, then Appointment. Changing the start or the length reads the new end. An overlap is announced.
4. **Add an event.** New, then Event. Each field reads its label. The time field announces itself as a combo box and reads each time as you press the arrow keys. Location is read as Location.
5. **Read the event.** In the month view it reads title, type, date, time and place, once each. The details read "Location" before the place.
6. **Finish a task.** The checkbox reads the task's name and its state. The confirmation message is announced without moving you.
7. **Search.** <kbd>⌘</kbd> <kbd>K</kbd>, type a place, use the arrow keys. Each result reads its name and which app it is in.
8. **Write a note.** The title and body are labelled. Bold and heading buttons say whether they are on. Autosaving does not interrupt.
9. **Delete a repeating event.** The three choices are read with their explanations. After choosing, you are not left at the top of the page.
10. **Mistakes.** Save an event with no title. The problem is announced and focus is on the field.
11. **Themes.** Each card reads its name, which version is picked and which theme is in use.
12. **Exam Line.** It is read as not available, and its notice can be closed.

Write down the browser, system version and anything confusing, even if it technically works.
