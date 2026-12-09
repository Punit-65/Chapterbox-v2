// 🧩 Practice: every chapter of a programming course comes with a small task, and the chapter counts as done only once
// you solved it, not when the video ends. Watching a chapter proves you sat through it; solving something from it proves
// you can do it (the cure for "tutorial hell").
//
// The tasks live here, by topic (loops, arrays, pointers, flexbox, …). A chapter gets the topic its title names (the
// most advanced one when it names several: "Functions & Recursion" is recursion); a chapter whose title names none
// (an intro, a project, a game) practises the topic before it. Chapters on the same topic get different tasks.
// - C, C++, Java, Python and JavaScript: write a program, run it on your computer, type what it prints. The answers are
//   numbers or short texts that only running real code gives.
// - HTML and CSS: write the page in the box; the page is built beside it and checked (elements, computed styles).
// Only courses from the 🚀 starter catalog get tasks (the language is known there). Settings can turn it off.
import { courseOf, isCourse, ownerOf, ownerVideos, partLen, partName, parts, reachOf, setDone, type Part, type Store, type Video } from './model';
import { examOf } from './starters';

export type Lang = 'c' | 'cpp' | 'java' | 'python' | 'js' | 'html' | 'css';
/** Write a program and type what it prints. */
export type OutTask = { id: string; kind: 'out'; q: string; a: string; hint: string };
/** One thing the page must have: an element matching `sel` (at least `n`), and then on the first one optionally a computed
 *  style (`css`: property and a pattern for its value), an attribute (`attr`), its text (`text`) or its width in pixels
 *  (`w`); or a pattern (`rule`) the page's CSS must contain. */
export type Check = { say: string; sel?: string; n?: number; css?: [string, string]; attr?: [string, string]; text?: string; w?: number; rule?: string };
/** Write an HTML page (with its CSS in a <style>); it is checked against `checks`. */
export type PageTask = { id: string; kind: 'page'; q: string; start: string; checks: Check[]; hint: string };
export type Task = OutTask | PageTask;
export type Topic = { id: string; name: string; words: RegExp; langs: Lang[]; generic?: boolean; tasks: Task[] };

const CODE: Lang[] = ['c', 'cpp', 'java', 'python', 'js'];
const OOP: Lang[] = ['cpp', 'java', 'python', 'js'];
const WEB: Lang[] = ['html', 'css'];
const out = (id: string, q: string, a: string, hint: string): OutTask => ({ id, kind: 'out', q, a, hint });
const page = (id: string, q: string, start: string, checks: Check[], hint: string): PageTask => ({ id, kind: 'page', q, start, checks, hint });

/** The topics, in the order courses teach them (a chapter naming several gets the last one it names). */
export const TOPICS: Topic[] = [
  {
    id: 'basics', name: 'First programs', langs: CODE, generic: true,
    words: /intro|install|setup|set up|set path|hello world|first .*program|basic structure|anatomy|what is|compiler|getting started|running javascript|comment|sample code|start here|basics|vs ?code|main\.c|terminal|extension|project folder|how java|cheat sheet|course structure|write javascript|console/,
    tasks: [
      out('b-hello', 'Write a program that prints exactly: Hello, Chapterbox!', 'Hello, Chapterbox!', 'Use your language’s print: printf, cout, System.out.println, print or console.log.'),
      out('b-pow', 'Make your program print 2 to the power 20, minus 12345.', '1036231', 'Multiply 2 by itself 20 times (or use a power function), then subtract.'),
      out('b-secs', 'Print how many seconds there are in a year of 365 days.', '31536000', 'seconds × minutes × hours × days.'),
    ],
  },
  {
    id: 'vars', name: 'Variables, types and input', langs: CODE,
    words: /variable|data ?types?|\btypes\b|primitive|literal|constant|\bconst\b|casting|type ?conversion|type casting|typedef|input|output|printf|format|declare|initializ|assignment|case sensitiv|var vs let|keyword|madlibs|mad libs/,
    tasks: [
      out('v-bill', 'Store a price of 499 and a quantity of 7 in variables, take 15% off the total and print what is left to pay.', '2969.05', 'total = price × quantity; then total × 0.85. Use a decimal type (float/double) for the result.'),
      out('v-temp', 'Convert 98.6 °F to Celsius with C = (F − 32) × 5 / 9 and print it.', '37', 'Careful: 5 / 9 with whole numbers is 0 in C, C++ and Java. Write 5.0 / 9.'),
      out('v-swap', 'Set a = 12 and b = 45. Swap them without using a third variable, then print a × 100 + b.', '4512', 'a = a + b; b = a − b; a = a − b.'),
    ],
  },
  {
    id: 'ops', name: 'Operators and maths', langs: CODE,
    words: /operator|arithmetic|expression|\bmath|precedence|order of operations|associativ|increment|decrement|remainder|modulo|working with numbers|decimal|exponent|calculator|hypotenuse|sizeof|instruction|random|augmented/,
    tasks: [
      out('o-mod', 'Print the remainder when 987654321 is divided by 97.', '30', 'The % operator gives the remainder.'),
      out('o-prec', 'Print the value of 7 + 3 * (10 - 4) / 2 - 8 % 3, written exactly like that in your language.', '14', 'Brackets first, then * / %, then + −.'),
      out('o-digits', 'Print the sum of the digits of 4815162342, using % 10 and / 10 (no strings).', '36', 'n % 10 is the last digit; n / 10 (whole-number division, // in Python) drops it.'),
    ],
  },
  {
    id: 'if', name: 'Conditions', langs: CODE,
    words: /\bif\b|else|switch|conditional|ternary|logical|comparison|relational|boolean|match-case|equality|golf code|counting cards|\band \/ or\b/,
    tasks: [
      out('c-leap', 'A year is a leap year if it divides by 4, except years that divide by 100 but not by 400. For 1900, 2000, 2024 and 2100, print yes or no, separated by spaces.', 'no yes yes no', 'if (y % 400 == 0) yes; else if (y % 100 == 0) no; else if (y % 4 == 0) yes; else no.'),
      out('c-grade', 'Marks 90 or more get A, 75 or more B, 50 or more C, the rest F. Print the grades for 95, 75, 49, 50 and 89 with nothing between them.', 'ABFCB', 'Check the highest grade first, with else if (elif) for the next ones.'),
      out('c-range', 'Using only if/else (no max/min functions), find the largest and the smallest of 37, −5 and 102, and print largest minus smallest.', '107', 'Compare a with b, then the winner with c.'),
    ],
  },
  {
    id: 'loops', name: 'Loops', langs: CODE,
    words: /loop|while|for.?each|iterat|break|continue|pattern|countdown|count backwards|odd numbers/,
    tasks: [
      out('l-35', 'Add up every number below 1000 that is a multiple of 3 or 5, and print the sum.', '233168', 'Loop i from 1 to 999; if i % 3 == 0 or i % 5 == 0, add it.'),
      out('l-primes', 'Count the prime numbers below 1000 and print the count.', '168', 'For each n, try dividing by every d from 2 while d × d ≤ n. Remember 1 is not prime.'),
      out('l-stars', 'A triangle of stars has 1 star in row 1, 2 in row 2, and so on. Print it for 5 rows with nested loops, then change it to count the stars in 25 rows. Type that count.', '325', 'Outer loop for rows, inner loop for the stars in a row; add 1 to a counter for each star.'),
      out('l-collatz', 'Start at n = 27. While n isn’t 1: if n is even, halve it, else make it 3n + 1. Count the steps and print the count.', '111', 'A while loop with a counter.'),
    ],
  },
  {
    id: 'strings', name: 'Strings', langs: CODE,
    words: /string|substring|escap|charact|word blanks|template literal|immutab|concaten|indexing|slicing|palindrome|nth character|quotes|plus equals/,
    tasks: [
      out('s-vowels', 'Count the vowels (a, e, i, o, u, any case) in "Programming is not about typing, it is about thinking" and print the count.', '16', 'Loop over the characters; lowercase each one before checking.'),
      out('s-rev', 'Reverse each word of "tutorial hell ends today", keeping the words in order, and print the result.', 'lairotut lleh sdne yadot', 'Split on spaces, reverse each word, join with spaces.'),
      out('s-pal', 'How many of these words read the same backwards: level, chapter, racecar, noon, python, madam? Write a function that checks one word, and print the count.', '4', 'Compare characters from both ends moving inwards.'),
    ],
  },
  {
    id: 'arrays', name: 'Arrays and lists', langs: CODE,
    words: /array|\blists?\b|tuple|vector|\b2d\b|multi.?dimensional|matri|for.?each|search|sort|fill|push\(|pop\(|shift\(|shopping list|collection|arraylist|linkedlist|arraydeque|stand in line/,
    tasks: [
      out('a-stats', 'In the array 12, 45, 7, 89, 23, 56, 34, 90, 1, 67: print (largest − smallest) + how many are even.', '93', 'One loop can track the largest, the smallest and the even count.'),
      out('a-sort', 'Sort 29, 3, 71, 45, 8, 16 from small to large with your own loops (no built-in sort), then print the two middle numbers like 1,2.', '16,29', 'Bubble sort: keep swapping neighbours that are in the wrong order.'),
      out('a-rev', 'Fill an array with 1 to 10, reverse it in place (no second array), then print the numbers at index 2 and index 7 (counting from 0) with a space between.', '8 3', 'Swap a[i] with a[n − 1 − i] for i up to n / 2.'),
      out('a-diag', 'Make a 3 × 3 grid with 1 to 9 row by row (1 2 3 / 4 5 6 / 7 8 9). Print the sum of both diagonals, counting the middle once.', '25', 'a[i][i] and a[i][2 − i]; the middle is a[1][1].'),
    ],
  },
  {
    id: 'objs', name: 'Objects', langs: ['js'],
    words: /\bobjects?\b|propert|dot notation|lookup|record collection|profile lookup/,
    tasks: [
      out('j-fruit', 'Make an object { apples: 3, mangoes: 5, bananas: 12 }. Add grapes: 7, delete mangoes, then print the sum of all its values (loop over it).', '22', 'for (const k in obj) or Object.values(obj).'),
      out('j-shop', 'Make const shop = { fruits: { apple: 40, kiwi: 25 }, veg: { onion: 30 } }. Raise every fruit price by 10 in a loop, then print shop.fruits.kiwi + shop["veg"]["onion"].', '65', 'for (const k in shop.fruits) shop.fruits[k] += 10.'),
    ],
  },
  {
    id: 'funcs', name: 'Functions', langs: CODE,
    words: /(?<!string |list |math |related |library |\) )functions?|(?<!string |array )methods?|return|argument|parameter|scope|overload|prototype|call by|inline|reusable|pass by/,
    tasks: [
      out('f-primes', 'Write a function isPrime(n). Use it to add up every prime below 2000, and print the sum.', '277050', 'isPrime returns false for n < 2, and when any d with d × d ≤ n divides n.'),
      out('f-gcd', 'Write gcd(a, b) and lcm(a, b) (lcm = a × b / gcd). Print gcd(1071, 462) + lcm(21, 6).', '63', 'gcd: while b ≠ 0, (a, b) = (b, a % b).'),
      out('f-tri', 'Write tri(n) that returns 1 + 2 + … + n. Print tri(1) + tri(2) + … + tri(20).', '1540', 'Call tri inside a loop and add up what it returns.'),
    ],
  },
  {
    id: 'recursion', name: 'Recursion', langs: CODE,
    words: /recurs/,
    tasks: [
      out('r-fact', 'Write factorial(n) that calls itself, and print factorial(12).', '479001600', 'factorial(0) = 1; factorial(n) = n × factorial(n − 1).'),
      out('r-fib', 'Write fib(n) that calls itself (fib(0) = 0, fib(1) = 1) and print fib(30).', '832040', 'fib(n) = fib(n − 1) + fib(n − 2). It takes a moment: that is a lot of calls!'),
      out('r-hanoi', 'Tower of Hanoi: write a function that moves n disks and counts each move. Print the count for 15 disks.', '32767', 'moves(n) = moves(n − 1) + 1 + moves(n − 1), and moves(0) = 0.'),
      out('r-digits', 'Write a function that adds up a number’s digits by calling itself, and print it for 2 to the power 50 (1125899906842624).', '76', 'digits(n) = n % 10 + digits(n / 10); digits(0) = 0. Use a 64-bit type (long long, long).'),
    ],
  },
  {
    id: 'pointers', name: 'Pointers and memory', langs: ['c', 'cpp'],
    words: /pointer|memory|address|malloc|calloc|realloc|dynamic memory|new and delete|dereferenc|reference|\bdma\b|null/,
    tasks: [
      out('p-swap', 'Write void swap(int *a, int *b). With x = 7 and y = 3, call swap(&x, &y), then print x * 10 + y.', '37', 'int t = *a; *a = *b; *b = t;'),
      out('p-walk', 'Make the array {5, 10, 15, 20, 25} and add it up using only a pointer (*p and p++), no [ ]. Print the sum.', '75', 'int *p = arr; then *p and p++ in a loop that runs 5 times.'),
      out('p-heap', 'Allocate an array of 50 ints on the heap (malloc or new), fill it with i × i for i = 1 to 50, print the sum, then free it.', '42925', 'Free it with free() (or delete[] in C++) when you are done.'),
    ],
  },
  {
    id: 'structs', name: 'Structures and enums', langs: ['c', 'cpp'],
    words: /\bstructs?\b|\bstructures\b|union|enum/,
    tasks: [
      out('st-top', 'Make a struct Student with a name and marks. Store Asha 88, Ravi 92 and Meera 79 in an array of structs, and print the name of the topper.', 'Ravi', 'Loop over the array and remember the index with the highest marks.'),
      out('st-dist', 'Make a struct Point {int x, y}. Write a function that takes two Points and returns the squared distance. Print it for (3, 4) and (−2, 16).', '169', '(x2 − x1)² + (y2 − y1)².'),
      out('st-enum', 'Make enum Day { MON, TUE, WED, THU, FRI, SAT, SUN }. Print FRI + SUN as numbers.', '10', 'An enum counts from 0 unless you say otherwise.'),
    ],
  },
  {
    id: 'dicts', name: 'Dictionaries, maps and sets', langs: ['python', 'java', 'cpp', 'js'],
    words: /dictionar|\bsets\b|& set|and set|hash|\bmaps?\b|hashmap|membership|key.?value/,
    tasks: [
      out('d-count', 'Count each letter of "bookkeeper" with a dictionary/map. Print the most frequent letter and its count together, like x9.', 'e3', 'map[letter] = map[letter] + 1, starting from 0.'),
      out('d-uniq', 'Put the words of "the cat and the hat and the bat" into a set and print how many different words there are.', '5', 'A set keeps each value once.'),
      out('d-phone', 'Make a phone book map: Asha → 111, Ravi → 222, Meera → 333. Change Ravi to 999, remove Asha, then print the sum of the numbers left.', '1332', 'Update by key, delete by key, then loop over the values.'),
    ],
  },
  {
    id: 'oop', name: 'Classes and objects', langs: OOP,
    words: /object.?oriented|\boops?\b|(?<!math )\bclass(es)?\b|constructor|destructor|getter|setter|\bstatic\b|this pointer|this keyword|this and super|encapsulat|access modifier|public|private|friend|member function|data member|instance|aggregation|composition|wrapper|tostring|magic method|property|creating our own java class|array of objects|object functions/,
    tasks: [
      out('oo-bank', 'Write a class BankAccount with deposit() and withdraw() (refuse a withdrawal bigger than the balance). Start at 1000, deposit 500, withdraw 2000, withdraw 300, then print the balance.', '1200', 'withdraw checks if (amount > balance) first.'),
      out('oo-rect', 'Write a class Rectangle with width, height and area(). Make 3 × 4, 5 × 6 and 7 × 2 and print the total area.', '56', 'A constructor sets width and height; area() returns width × height.'),
      out('oo-avg', 'Write a class Student with a list of marks and average(). Asha has 80, 90, 70; Ravi has 60, 75, 90. Print the higher average.', '80', 'average() = sum of marks / number of marks.'),
    ],
  },
  {
    id: 'inherit', name: 'Inheritance and polymorphism', langs: OOP,
    words: /inherit|polymorph|interface|abstract|virtual|overrid|super|derived|base class|duck typing|dynamic method dispatch|visibility mode|protected/,
    tasks: [
      out('i-shapes', 'Make a class Shape with area(), and Circle(r) and Square(side) that override it. For Circle(1), Square(3), Circle(2), Square(1), print the total area to 2 decimals.', '25.71', 'π r² for a circle, side² for a square; loop over a list of Shapes.'),
      out('i-animals', 'Make Animal with speak(); Dog says Woof and Cat says Meow. For a list Dog, Cat, Cat, Dog, Dog, call speak() on each and print everything joined with nothing between.', 'WoofMeowMeowWoofWoof', 'The list holds Animals; each object answers with its own speak().'),
      out('i-pay', 'Employee(salary) has pay() = salary. Manager extends Employee and overrides pay() = salary + 20% bonus. For Employee 30000, Manager 50000, Employee 25000, print the total pay.', '115000', 'Manager’s pay() can call the parent’s and add 20%.'),
    ],
  },
  {
    id: 'errors', name: 'Errors and exceptions', langs: OOP,
    words: /exception|errors?\b|\btry\b|catch|throw|finally/,
    tasks: [
      out('e-div', 'Divide 100 by each of 5, 0, 4, 0, 10. When the divisor is 0, throw (raise) an error and catch it. Print the sum of the good results, a space, then how many failed.', '55 2', 'throw when the divisor is 0; catch it inside the loop and count it.'),
      out('e-age', 'Write setAge(age) that throws an error when age < 0 or age > 150. Call it for 25, −3, 40, 200, 99, catching the errors, and print how many ages were accepted.', '3', 'try { setAge(x); ok++ } catch { … }'),
    ],
  },
  {
    id: 'files', name: 'Files', langs: ['c', 'cpp', 'java', 'python'],
    words: /file ?i\/o|file input|file handling|(read|writ)\w* (to )?files?|working with files|file detection|fopen|open\(\) and eof/,
    tasks: [
      out('fi-nums', 'Write the numbers 1 to 100 into numbers.txt, one per line. Close it, read it back, and print the sum of the numbers that are multiples of 7.', '735', 'Write in one loop; open the file again for reading in a second loop.'),
      out('fi-colors', 'Write three lines red, green and blue to colors.txt. Read the file back and print how many characters it has, not counting the newlines.', '12', 'Read line by line and add up each line’s length without the newline.'),
    ],
  },
  {
    id: 'modules', name: 'Modules and libraries', langs: CODE,
    words: /module|\bpip\b|package|import|export|(?<!string )librar|header|namespace|if name|javadoc|annotation|interpreter|compiled|interpreted|external/,
    tasks: [
      out('m-sqrt', 'Use your language’s maths library to print the square root of 2 to 5 decimal places.', '1.41421', 'sqrt from math.h / cmath / Math / the math module.'),
      out('m-circle', 'Use the library’s π to print the area of a circle with radius 7, to 2 decimals.', '153.94', 'M_PI, Math.PI or math.pi.'),
    ],
  },
  {
    id: 'advanced', name: 'Lambdas, templates and more', langs: OOP,
    words: /lambda|comprehension|\bmap\b|filter|reduce|decorator|generic|template(?! literal)|\bstl\b|functor|function object|higher.?order|arrow function|spread|rest operator|destructur|\*args|kwargs|anonymous|closure|callback|advanced|varargs|default parameter|iterable/,
    tasks: [
      out('h-mapfilter', 'With filter and map (or a list comprehension / lambdas), take 1 to 50, keep the multiples of 3, square them and add them up. Print the sum.', '13464', 'filter(x % 3 == 0) → map(x × x) → sum.'),
      out('h-sortkey', 'Sort banana, kiwi, apple, fig, cherry by length, and words of the same length alphabetically, using your own comparator or key function. Print them joined by commas.', 'fig,kiwi,apple,banana,cherry', 'Compare lengths first; if equal, compare the words.'),
      out('h-generic', 'Write one generic (template) function that returns the largest item of a list. Use it on 3, 9, 2 and on pear, apple, plum, and print both results with a space between.', '9 plum', 'Words compare alphabetically, so plum beats pear.'),
    ],
  },
  {
    id: 'dates', name: 'Dates and times', langs: ['java', 'python', 'js'],
    words: /\bdates?\b|\btimes?\b|calendar|clock|timezone|java\.time|datetime/,
    tasks: [
      out('dt-days', 'With your date library, print how many days there are from 26 January 2026 to 15 August 2026.', '201', 'Subtract two dates and take the days.'),
      out('dt-dow', 'With your date library, print the day of the week of 15 August 1947 (like Monday).', 'Friday', 'Python: strftime("%A"); Java: getDayOfWeek(); JS: toLocaleDateString with weekday.'),
    ],
  },
  {
    id: 'async', name: 'Threads and async', langs: OOP,
    words: /thread|async|await|promise|fetch|settimeout|setinterval|timertask|concurren|backend|request api|weather api/,
    tasks: [
      out('t-sum', 'Split adding 1 to 1,000,000 into 4 threads (or async tasks), each adding a quarter, then add their results and print the total.', '500000500000', 'Use a 64-bit number. Join (await) all four before adding.'),
      out('t-wait', 'Wait 100, 200 and 300 milliseconds at the same time (threads, or Promise.all), and print the time it took in milliseconds, rounded to the nearest hundred.', '300', 'Run together, the waits overlap: it takes as long as the longest one, not the sum.'),
    ],
  },
  {
    id: 'dom', name: 'The DOM', langs: ['js'],
    words: /\bdom\b|document object|html,? css,? (and )?javascript|together|html css review/,
    tasks: [
      out('dom-li', 'Make a page with an empty <ul id="sq">. With a JavaScript loop, add an <li> for each of 1 to 50 holding its square (1, 4, 9 …). Then run this in the console and type what it prints: [...document.querySelectorAll(\'#sq li\')].reduce((t, li) => t + Number(li.textContent), 0)', '42925', 'document.createElement("li"), li.textContent = i * i, list.appendChild(li).'),
      out('dom-sum', 'Put five <input type="number"> boxes on a page with 3, 8, 15, 4, 20 typed in. With JavaScript, read every box with querySelectorAll and print the sum of their values.', '50', 'Input values are strings: Number(box.value).'),
    ],
  },
  {
    id: 'events', name: 'Events', langs: ['js'],
    words: /\bevents?\b|click|listener|keyboard|building game/,
    tasks: [
      out('ev-double', 'Make a button and a number starting at 1. Each click doubles the number and shows it. Click it 10 times: what does it show?', '1024', 'button.addEventListener("click", () => { n *= 2; out.textContent = n })'),
      out('ev-len', 'Make a text box and a line under it that shows how many characters are in the box, updated on every "input" event. Type tutorial hell: what does it show?', '13', 'box.addEventListener("input", …) and box.value.length. Spaces count.'),
    ],
  },
  {
    id: 'storage', name: 'Local storage and JSON', langs: ['js'],
    words: /local ?storage|json/,
    tasks: [
      out('ls-visits', 'Count page visits in localStorage: on every load, read "visits" (0 when missing), add 1, save it and show it. Clear it, then reload the page 5 times: what does it show?', '5', 'localStorage.getItem / setItem store strings: use Number().'),
      out('ls-json', 'Print JSON.stringify({ a: [1, 2, 3], b: "hi" }).length and type it.', '22', 'Count the characters of the JSON text: quotes, brackets and commas too.'),
    ],
  },

  // ---------------- HTML and CSS: write the page, it is checked live ----------------
  {
    id: 'h-basics', name: 'Your first page', langs: WEB, generic: true,
    words: /intro|what is html|boilerplate|first html|html basics|structure|setup|vs ?code|index\.html|live server|project folder|\btags\b|start here|skit|download/,
    tasks: [
      page('h-first', 'Write a full HTML page: a <title>, one <h1> and one <p>.', '<!DOCTYPE html>\n<html>\n<head>\n  \n</head>\n<body>\n  \n</body>\n</html>\n', [
        { say: 'a <title> with some text', sel: 'title', text: '\\S' },
        { say: 'an <h1>', sel: 'h1', text: '\\S' },
        { say: 'a <p> paragraph', sel: 'p', text: '\\S' },
      ], 'The <title> goes in <head>; what shows on the page goes in <body>.'),
      page('h-first2', 'Make a page with one <h1>, three <p> paragraphs and a line (<hr>) between the heading and the paragraphs.', '<body>\n  \n</body>\n', [
        { say: 'an <h1>', sel: 'h1' },
        { say: 'three <p>', sel: 'p', n: 3 },
        { say: 'an <hr> line', sel: 'hr' },
      ], '<hr> has no closing tag.'),
    ],
  },
  {
    id: 'h-text', name: 'Headings and text', langs: WEB,
    words: /heading|paragraph|text formatting|bold|italic|\bpre\b|basic html tags/,
    tasks: [
      page('h-heads', 'Make an <h1>, two <h2> under it, and a paragraph with one word in <strong> and one in <em>.', '<body>\n  \n</body>\n', [
        { say: 'an <h1>', sel: 'h1' },
        { say: 'two <h2>', sel: 'h2', n: 2 },
        { say: 'a <strong> word inside a <p>', sel: 'p strong' },
        { say: 'an <em> word inside a <p>', sel: 'p em' },
      ], '<p>This is <strong>important</strong> and <em>this</em> is stressed.</p>'),
      page('h-pre', 'Show a quote in a <blockquote>, a code sample in <pre><code>, and a word that is <mark>ed.', '<body>\n  \n</body>\n', [
        { say: 'a <blockquote>', sel: 'blockquote' },
        { say: '<code> inside <pre>', sel: 'pre code' },
        { say: 'a <mark>', sel: 'mark' },
      ], '<pre> keeps spaces and line breaks as you typed them.'),
    ],
  },
  {
    id: 'h-links', name: 'Links and images', langs: WEB,
    words: /\blinks?\b|hyperlink|images?\b|\bimg\b|icons/,
    tasks: [
      page('h-link', 'Add a link to https://www.youtube.com that opens in a new tab, and an image with alt text.', '<body>\n  \n</body>\n', [
        { say: 'a link to https://www.youtube.com', sel: 'a[href^="https://www.youtube.com"]' },
        { say: 'it opens in a new tab (target="_blank")', sel: 'a[href^="https://www.youtube.com"][target="_blank"]' },
        { say: 'an <img> with alt text', sel: 'img[alt]:not([alt=""])' },
      ], '<a href="…" target="_blank">…</a> and <img src="…" alt="what the picture shows">'),
      page('h-anchor', 'Make a link that jumps to a part of the same page: a link to #about, and a section with id="about" holding an <h2>.', '<body>\n  \n</body>\n', [
        { say: 'a link to #about', sel: 'a[href="#about"]' },
        { say: 'an element with id="about"', sel: '#about' },
        { say: 'an <h2> inside it', sel: '#about h2' },
      ], 'href="#about" jumps to the element whose id is about.'),
    ],
  },
  {
    id: 'h-lists', name: 'Lists', langs: WEB,
    words: /\blists?\b|list style/,
    tasks: [
      page('h-list', 'Make a <ul> with 3 items, an <ol> with 2 items, and put a small <ul> inside one of the first list’s items.', '<body>\n  \n</body>\n', [
        { say: 'a <ul> with 3 items', sel: 'body > ul > li', n: 3 },
        { say: 'an <ol> with 2 items', sel: 'ol > li', n: 2 },
        { say: 'a <ul> inside an <li>', sel: 'li ul li' },
      ], 'A list inside a list goes inside an <li>, before its </li>.'),
    ],
  },
  {
    id: 'h-tables', name: 'Tables', langs: WEB,
    words: /table/,
    tasks: [
      page('h-table', 'Make a timetable: a <table> with a heading row of 3 <th> in <thead>, and 2 rows of 3 <td> in <tbody>.', '<body>\n  \n</body>\n', [
        { say: 'a <thead> row with 3 <th>', sel: 'thead tr th', n: 3 },
        { say: '2 rows in <tbody>', sel: 'tbody tr', n: 2 },
        { say: '6 <td> cells in <tbody>', sel: 'tbody td', n: 6 },
      ], '<table><thead><tr><th>…</th></tr></thead><tbody><tr><td>…</td></tr></tbody></table>'),
    ],
  },
  {
    id: 'h-forms', name: 'Forms', langs: WEB,
    words: /\bforms?\b|input|buttons?\b/,
    tasks: [
      page('h-form', 'Make a sign-up <form>: a text box with a <label for> pointing at its id, an email box that is required, a <select> with 3 options and a submit button.', '<body>\n  <form>\n    \n  </form>\n</body>\n', [
        { say: 'a <label for> that matches an input’s id', sel: 'form label[for]' , attr: ['for', '\\S'] },
        { say: 'a required email box', sel: 'form input[type="email"][required]' },
        { say: 'a <select> with 3 options', sel: 'form select option', n: 3 },
        { say: 'a submit button', sel: 'form button:not([type="button"]):not([type="reset"]), form input[type="submit"]' },
      ], '<label for="name">Name</label> <input id="name">'),
    ],
  },
  {
    id: 'h-layout', name: 'Page layout', langs: WEB,
    words: /layout|header|footer|\bmain\b|semantic|\bdiv\b|\bspan\b|section|navigation|\bnav\b|seo-friendly/,
    tasks: [
      page('h-semantic', 'Lay out a page: a <header> with a <nav> of 3 links, a <main> with 2 <section>s, and a <footer>.', '<body>\n  \n</body>\n', [
        { say: 'a <nav> with 3 links inside <header>', sel: 'header nav a', n: 3 },
        { say: '2 <section>s inside <main>', sel: 'main section', n: 2 },
        { say: 'a <footer>', sel: 'footer' },
      ], 'header, main and footer are siblings inside <body>.'),
    ],
  },
  {
    id: 'h-media', name: 'Audio, video and embeds', langs: WEB,
    words: /audio|video|embed|iframe/,
    tasks: [
      page('h-video', 'Put a <video> with controls on the page, and embed a YouTube video with an <iframe>.', '<body>\n  \n</body>\n', [
        { say: 'a <video> with controls', sel: 'video[controls]' },
        { say: 'an <iframe> showing YouTube', sel: 'iframe[src*="youtube"]' },
      ], 'YouTube’s Share → Embed gives you the <iframe> code.'),
    ],
  },
  {
    id: 'h-meta', name: 'Meta tags and SEO', langs: WEB,
    words: /\bseo\b(?!-friendly)|meta|favicon/,
    tasks: [
      page('h-meta', 'In <head>, add a meta description, the mobile viewport meta tag and a favicon link.', '<!DOCTYPE html>\n<html>\n<head>\n  <title>My page</title>\n  \n</head>\n<body></body>\n</html>\n', [
        { say: 'a meta description with text', sel: 'meta[name="description"]', attr: ['content', '\\S'] },
        { say: 'the viewport meta tag', sel: 'meta[name="viewport"]', attr: ['content', 'width=device-width'] },
        { say: 'a favicon link', sel: 'link[rel~="icon"]' },
      ], '<meta name="viewport" content="width=device-width, initial-scale=1">'),
    ],
  },
  {
    id: 'c-basics', name: 'First CSS', langs: WEB, generic: true,
    words: /css basics|introduction to css|what is css|first css|how css works|css3 course|css course|mini project|card project|final project|finish the project/,
    tasks: [
      page('c-first', 'Style this page with a <style> block: make the <h1> blue and the <p> text 18px.', '<style>\n  \n</style>\n<h1>Hello</h1>\n<p>Some text</p>\n', [
        { say: 'the h1 is blue', sel: 'h1', css: ['color', '^rgb\\(0, 0, 255\\)$'] },
        { say: 'the p is 18px', sel: 'p', css: ['font-size', '^18px$'] },
      ], 'h1 { color: blue; }  p { font-size: 18px; }'),
    ],
  },
  {
    id: 'c-select', name: 'Selectors', langs: WEB,
    words: /selector|\bid\b|combinator|specificity|organization/,
    tasks: [
      page('c-sel', 'Without changing the HTML: make the .note paragraph green, give #main a 2px solid border, and make only the links inside .menu bold.', '<style>\n  \n</style>\n<div id="main">\n  <p class="note">A note</p>\n  <p>Plain text <a href="#">a link</a></p>\n  <ul class="menu"><li><a href="#">Home</a></li><li><a href="#">About</a></li></ul>\n</div>\n', [
        { say: '.note is green', sel: '.note', css: ['color', '^rgb\\(0, 128, 0\\)$'] },
        { say: '#main has a 2px solid border', sel: '#main', css: ['border-top-style', '^solid$'] },
        { say: '#main border is 2px', sel: '#main', css: ['border-top-width', '^2px$'] },
        { say: 'links inside .menu are bold', sel: '.menu a', css: ['font-weight', '^(700|bold)$'] },
        { say: 'other links are not bold', sel: 'p a', css: ['font-weight', '^(400|normal)$'] },
      ], '.class, #id, and ".menu a" means an a anywhere inside .menu.'),
    ],
  },
  {
    id: 'c-colors', name: 'Colors and backgrounds', langs: WEB,
    words: /colou?rs?|background|gradient|shadow/,
    tasks: [
      page('c-card', 'Make .card dark: background #222, white text, and a box-shadow.', '<style>\n  \n</style>\n<div class="card">Dark card</div>\n', [
        { say: 'background #222', sel: '.card', css: ['background-color', '^rgb\\(34, 34, 34\\)$'] },
        { say: 'white text', sel: '.card', css: ['color', '^rgb\\(255, 255, 255\\)$'] },
        { say: 'a box-shadow', sel: '.card', css: ['box-shadow', '^(?!none).+'] },
      ], 'box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);'),
    ],
  },
  {
    id: 'c-box', name: 'The box model', langs: WEB,
    words: /box model|margin|padding|border|box.sizing|devtools|height and width|sizes?\b|units/,
    tasks: [
      page('c-box', 'Make .box 200px wide with 20px padding and a 5px solid border, but keep its total width at exactly 200px.', '<style>\n  \n</style>\n<div class="box">Box</div>\n', [
        { say: '20px padding', sel: '.box', css: ['padding-left', '^20px$'] },
        { say: 'a 5px border', sel: '.box', css: ['border-left-width', '^5px$'] },
        { say: 'total width 200px on screen', sel: '.box', w: 200 },
      ], 'box-sizing: border-box; puts padding and border inside the width.'),
    ],
  },
  {
    id: 'c-text', name: 'Fonts and text', langs: WEB,
    words: /font|text styl|text-|typograph|styling links/,
    tasks: [
      page('c-type', 'Make the h1 40px and centred, the .tag paragraph all capitals (with CSS, not by retyping), and the link without an underline.', '<style>\n  \n</style>\n<h1>Title</h1>\n<p class="tag">new arrival</p>\n<a href="#">a link</a>\n', [
        { say: 'h1 is 40px', sel: 'h1', css: ['font-size', '^40px$'] },
        { say: 'h1 is centred', sel: 'h1', css: ['text-align', '^center$'] },
        { say: '.tag is in capitals', sel: '.tag', css: ['text-transform', '^uppercase$'] },
        { say: 'the link has no underline', sel: 'a', css: ['text-decoration-line', '^none$'] },
      ], 'text-align, text-transform, text-decoration.'),
    ],
  },
  {
    id: 'c-position', name: 'Display and position', langs: WEB,
    words: /display|position|float|overflow|z-index|columns/,
    tasks: [
      page('c-badge', 'Pin the .badge to the top-right corner of .card: 10px from the top and 10px from the right of the card (not of the page). Make the span display as a block.', '<style>\n  \n</style>\n<div class="card">Card <span>block me</span><div class="badge">NEW</div></div>\n', [
        { say: '.card is position: relative', sel: '.card', css: ['position', '^relative$'] },
        { say: '.badge is position: absolute', sel: '.badge', css: ['position', '^absolute$'] },
        { say: '.badge top 10px, right 10px', sel: '.badge', css: ['top', '^10px$'] },
        { say: '.badge right 10px', sel: '.badge', css: ['right', '^10px$'] },
        { say: 'the span is display: block', sel: '.card span', css: ['display', '^block$'] },
      ], 'absolute positions against the nearest parent that is not static.'),
    ],
  },
  {
    id: 'c-flex', name: 'Flexbox', langs: WEB,
    words: /flex/,
    tasks: [
      page('c-flex', 'Make .row a flexbox: its three boxes spread out with space between them and centred vertically.', '<style>\n  .row { height: 120px; border: 1px solid #999; }\n  \n</style>\n<div class="row"><div>A</div><div>B</div><div>C</div></div>\n', [
        { say: '.row is display: flex', sel: '.row', css: ['display', '^flex$'] },
        { say: 'space between the boxes', sel: '.row', css: ['justify-content', '^space-between$'] },
        { say: 'centred vertically', sel: '.row', css: ['align-items', '^center$'] },
      ], 'display: flex; justify-content: …; align-items: …;'),
    ],
  },
  {
    id: 'c-grid', name: 'Grid', langs: WEB,
    words: /grid/,
    tasks: [
      page('c-grid', 'Make .grid a CSS grid of 3 equal columns with a 10px gap.', '<style>\n  \n</style>\n<div class="grid"><div>1</div><div>2</div><div>3</div><div>4</div><div>5</div><div>6</div></div>\n', [
        { say: '.grid is display: grid', sel: '.grid', css: ['display', '^grid$'] },
        { say: '3 columns', sel: '.grid', css: ['grid-template-columns', '^\\S+ \\S+ \\S+$'] },
        { say: '10px gap', sel: '.grid', css: ['column-gap', '^10px$'] },
      ], 'grid-template-columns: repeat(3, 1fr); gap: 10px;'),
    ],
  },
  {
    id: 'c-responsive', name: 'Media queries', langs: WEB,
    words: /media quer|responsive/,
    tasks: [
      page('c-media', 'On screens narrower than 600px, hide .menu (the box beside this page is 400px wide). Keep it visible on wide screens.', '<style>\n  \n</style>\n<nav class="menu">Home · About · Contact</nav>\n<p>Content</p>\n', [
        { say: 'a @media rule', rule: '@media[^{]*max-width' },
        { say: '.menu is hidden here', sel: '.menu', css: ['display', '^none$'] },
        { say: 'only inside the @media rule', rule: '@media[^{]*\\{[^@]*\\.menu' },
      ], '@media (max-width: 600px) { .menu { display: none; } }'),
    ],
  },
  {
    id: 'c-anim', name: 'Transitions and animations', langs: WEB,
    words: /transition|transform|animation|keyframe|hover/,
    tasks: [
      page('c-anim', 'Make .btn grow to 1.1× on hover with a 0.3s transition, and make .spin turn round forever with @keyframes.', '<style>\n  \n</style>\n<button class="btn">Hover me</button>\n<div class="spin">⟳</div>\n', [
        { say: '.btn has a 0.3s transition', sel: '.btn', css: ['transition-duration', '^0\\.3s$'] },
        { say: 'a :hover rule with transform: scale', rule: ':hover[^{]*\\{[^}]*scale' },
        { say: '@keyframes', rule: '@keyframes' },
        { say: '.spin runs an animation', sel: '.spin', css: ['animation-name', '^(?!none$).+'] },
        { say: 'it repeats forever', sel: '.spin', css: ['animation-iteration-count', '^infinite$'] },
      ], 'animation: spin 2s linear infinite;  @keyframes spin { to { transform: rotate(360deg); } }'),
    ],
  },
  {
    id: 'c-pseudo', name: 'Pseudo-classes and elements', langs: WEB,
    words: /pseudo|dropdown|pagination/,
    tasks: [
      page('c-pseudo', 'Colour every odd list item light grey with :nth-child, make the first letter of the paragraph big with ::first-letter, and change the link colour on :hover.', '<style>\n  \n</style>\n<ul><li>One</li><li>Two</li><li>Three</li></ul>\n<p>Once upon a time…</p>\n<a href="#">Hover me</a>\n', [
        { say: 'odd items have a background', sel: 'li:nth-child(1)', css: ['background-color', '^(?!rgba\\(0, 0, 0, 0\\)$).+'] },
        { say: 'even items don’t', sel: 'li:nth-child(2)', css: ['background-color', '^rgba\\(0, 0, 0, 0\\)$'] },
        { say: 'a ::first-letter rule', rule: '::?first-letter' },
        { say: 'an a:hover rule', rule: 'a:hover' },
      ], 'li:nth-child(odd) { … }  p::first-letter { … }  a:hover { … }'),
    ],
  },
  {
    id: 'c-vars', name: 'CSS variables', langs: WEB,
    words: /variables|functions|more css features/,
    tasks: [
      page('c-vars', 'Make a --brand colour of #e63946 on :root, and use it with var() for the h1 text and the button background.', '<style>\n  \n</style>\n<h1>Brand</h1>\n<button>Buy</button>\n', [
        { say: 'a --brand variable', rule: '--brand\\s*:' },
        { say: 'h1 uses it', sel: 'h1', css: ['color', '^rgb\\(230, 57, 70\\)$'] },
        { say: 'the button uses it', sel: 'button', css: ['background-color', '^rgb\\(230, 57, 70\\)$'] },
        { say: 'with var()', rule: 'var\\(\\s*--brand' },
      ], ':root { --brand: #e63946; }  h1 { color: var(--brand); }'),
    ],
  },
];

const HTML_TOPICS = new Set(['h-basics', 'h-text', 'h-links', 'h-lists', 'h-tables', 'h-forms', 'h-layout', 'h-media', 'h-meta']);
/** The topics of a language, in teaching order. A CSS course doesn't teach HTML, so it skips HTML's (its first chapter
 *  still practises a page). */
export function topicsOf(lang: Lang): Topic[] {
  const t = TOPICS.filter((x) => x.langs.includes(lang));
  return lang === 'css' ? t.filter((x) => !HTML_TOPICS.has(x.id)) : t;
}
export const allTasks = (): Task[] => TOPICS.flatMap((t) => t.tasks);

const LANGS: Record<string, Lang> = { C: 'c', 'C++': 'cpp', Java: 'java', Python: 'python', JavaScript: 'js', HTML: 'html', CSS: 'css' };
/** The language a course teaches, from the 🚀 starter catalog (null for anything else). */
export function langOfCourse(id: string): Lang | null {
  for (const s of examOf('code')?.subjects ?? []) for (const o of s.options) if (o.lists.some((l) => l.id === id)) return LANGS[s.subject] ?? null;
  return null;
}
/** The language a video's course teaches, or null. */
export function langOf(s: Store, v: Video): Lang | null {
  const c = courseOf(s, v);
  return langOfCourse(c ? c.id : v.ytId);
}

/** The topic a chapter title names: the most advanced (latest) one among the specific topics it names, else the latest
 *  generic one (intro, setup) it names, else null. */
export function topicOf(title: string, lang: Lang): Topic | null {
  const t = title.toLowerCase();
  const ts = topicsOf(lang);
  let best: Topic | null = null, generic: Topic | null = null;
  for (const x of ts) if (x.words.test(t)) {
    if (x.generic) generic = x;
    else best = x;
  }
  return best ?? generic;
}

export type Assigned = { topic: Topic; task: Task };
/** Every part of a course with its practice task, in order (keys "videoId:partKey"). A part whose title names no topic
 *  practises the one before it; one before any topic gets the first; a course whose titles name none at all ("Part 3")
 *  follows the language's topics by how far into the course the part is. Parts on the same topic take turns through
 *  its tasks. */
export function assign(s: Store, vids: Video[], lang: Lang): Map<string, Assigned> {
  const all: { k: string; title: string }[] = [];
  for (const v of vids) for (const p of parts(s, v)) all.push({ k: `${v.id}:${p.key}`, title: partName(v, p) });
  const ts = topicsOf(lang);
  let found = all.map((x) => topicOf(x.title, lang));
  if (!found.some(Boolean)) found = all.map((_, i) => ts[Math.min(ts.length - 1, Math.floor((i * ts.length) / Math.max(1, all.length)))]);
  const used = new Map<string, number>(), res = new Map<string, Assigned>();
  let last: Topic = ts[0];
  all.forEach((x, i) => {
    const topic = found[i] ?? last;
    last = topic;
    const n = used.get(topic.id) ?? 0;
    used.set(topic.id, n + 1);
    res.set(x.k, { topic, task: topic.tasks[n % topic.tasks.length] });
  });
  return res;
}

/** Is practice on (Settings), for coding courses. */
export const practiceOn = (s: Store) => s.settings?.practice !== false;

/** A chapter's practice task, or null when it has none (not a coding course, or practice is off). */
export function practiceFor(s: Store, v: Video, p: Part): Assigned | null {
  if (!practiceOn(s)) return null;
  const lang = langOf(s, v);
  if (!lang) return null;
  const o = ownerOf(s, v);
  return assign(s, isCourse(o) ? ownerVideos(s, o) : [v], lang).get(`${v.id}:${p.key}`) ?? null;
}

/** Did you solve this part's practice task (any task: a chapter's task may change when its course's chapters do). */
export const solved = (v: Video, p: Part) => !!v.prac?.[p.key];
/** This part can't be done yet: it has a practice task you haven't solved. */
export const needsPractice = (s: Store, v: Video, p: Part) => !v.done?.[p.key] && !solved(v, p) && !!practiceFor(s, v, p);
/** You watched it to its end, but its practice task is still to do. */
export const watchedOnly = (s: Store, v: Video, p: Part) => {
  const len = partLen(v, p);
  return !!len && reachOf(v, p) >= len - 5 && needsPractice(s, v, p);
};

/** Mark a part done, unless its practice task is still to solve (then nothing changes and it says false). */
export function finishPart(s: Store, v: Video, p: Part, k: string, diff?: (v: Video, p: Part) => number): boolean {
  if (needsPractice(s, v, p)) return false;
  setDone(s, v, p, true, k, diff);
  return !!v.done[p.key];
}

/** Practice solved: remembered, and the chapter is done (solving it is what finishes a chapter). */
export function solve(s: Store, v: Video, p: Part, taskId: string, k: string, diff?: (v: Video, p: Part) => number) {
  (v.prac ??= {})[p.key] = taskId;
  if (!v.done[p.key]) setDone(s, v, p, true, k, diff);
}

const norm = (x: string) =>
  x.trim().replace(/^["'`]|["'`]$/g, '').replace(/\s*,\s*/g, ',').replace(/\s+/g, ' ').toLowerCase();
const num = (x: string) => (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(x) ? Number(x) : null);
/** Is this what the program prints? Spaces, case and quotes don't matter; numbers may have more decimals (25.7079…
 *  for 25.71) or zeros (37.0 for 37), but a whole-number answer must be that number. */
export function checkAnswer(task: OutTask, given: string): boolean {
  const a = norm(task.a), g = norm(given.replace(/[−]/g, '-'));
  if (!g) return false;
  if (a === g) return true;
  const as = a.split(/[ ,]/), gs = g.split(/[ ,]/);
  if (as.length !== gs.length) return false;
  return as.every((x, i) => {
    const ea = num(x), eg = num(gs[i]);
    if (ea === null || eg === null) return x === gs[i];
    const dec = (x.split('.')[1] ?? '').length;
    return Math.abs(ea - eg) <= (dec ? 0.5 * 10 ** -dec : 0) + 1e-6;
  });
}

/** Check a page you built: which checks pass (in order). `doc` is the page, rendered (computed styles need that). */
export function checkPage(task: PageTask, doc: Document): boolean[] {
  const win = doc.defaultView;
  const css = [...doc.querySelectorAll('style')].map((x) => x.textContent || '').join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  return task.checks.map((c) => {
    try {
      if (c.rule && !new RegExp(c.rule, 'i').test(css)) return false;
      if (!c.sel) return !!c.rule;
      const els = doc.querySelectorAll(c.sel);
      if (els.length < (c.n ?? 1)) return false;
      const el = els[0] as HTMLElement;
      if (c.text && !new RegExp(c.text, 'i').test(el.textContent || '')) return false;
      if (c.attr && !new RegExp(c.attr[1], 'i').test(el.getAttribute(c.attr[0]) ?? '')) return false;
      if (c.css) {
        if (!win) return false;
        const v = win.getComputedStyle(el).getPropertyValue(c.css[0]).trim();
        if (!new RegExp(c.css[1], 'i').test(v)) return false;
      }
      if (c.w != null && Math.abs(el.getBoundingClientRect().width - c.w) > 0.5) return false;
      return true;
    } catch {
      return false;
    }
  });
}
