"""Small transparent starter corpus, written for Dcode (not pretrained weights)."""
SEED_CODE = '''# Python examples
from pathlib import Path
import json


def greet(name: str) -> str:
    return f"Hello, {name}!"


def factorial(n: int) -> int:
    if n < 0:
        raise ValueError("n must be non-negative")
    result = 1
    for value in range(2, n + 1):
        result *= value
    return result


def fibonacci(count: int) -> list[int]:
    numbers = []
    a, b = 0, 1
    for _ in range(count):
        numbers.append(a)
        a, b = b, a + b
    return numbers


def read_json(path: str) -> dict:
    with open(path, "r", encoding="utf-8") as file:
        return json.load(file)


def write_json(path: str, data: dict) -> None:
    with open(path, "w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)


class Counter:
    def __init__(self, value=0):
        self.value = value

    def increment(self):
        self.value += 1
        return self.value


def binary_search(items, target):
    left, right = 0, len(items) - 1
    while left <= right:
        middle = (left + right) // 2
        if items[middle] == target:
            return middle
        if items[middle] < target:
            left = middle + 1
        else:
            right = middle - 1
    return -1


def main():
    print(greet("Dcode"))
    for number in fibonacci(10):
        print(number)


if __name__ == "__main__":
    main()

// JavaScript examples
function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

async function loadData(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return await response.json();
}

function unique(values) {
  return [...new Set(values)];
}

const square = (value) => value * value;
const numbers = [1, 2, 3, 4, 5];
console.log(numbers.map(square));

/* SQL example */
SELECT name, COUNT(*) AS total
FROM projects
WHERE active = 1
GROUP BY name
ORDER BY total DESC;
'''
