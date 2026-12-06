# Pacman Conquest — уики

Добре дошли. Това е описанието на играта **pacman-conquest** (папка `/Users/dizag/projects/pacman-conquest`, клон `main`). Всичко тук е сверено с кода към 2026-12-06 (commit `29ca1b7` — „World map above the command panel, both open by themselves; drop the seat-free line“, плюс двата малки commit-а след него: `f4603d4` (изборът при портал е кутия върху лабиринта) и `b3eda05` (задържана стрелка завива само веднъж)).

## Какво е играта, с едно изречение
Pac-Man с **два бутона** (завой наляво / надясно), в който лабиринтът се върти около теб, а много играчи по мрежата завладяват лабиринти, свързани в обща карта на света.

Източник на визията: `game_design_document.md` (LABYRINTH EMPIRE GDD v0.1). Кое от нея е направено и кое не — вижте [Състояние](mgr-status.md) и [Дизайн срещу код](design-gdd-vs-code.md).

## Откъде да започна
| Ако сте... | Започнете от | После |
|---|---|---|
| Мениджър | [Обзор на продукта](mgr-overview.md) | [Състояние](mgr-status.md), [Пътна карта](mgr-roadmap.md), [Рискове](mgr-risks.md), [Речник](glossary.md) |
| Дизайнер | [Правила на играта](design-rules.md) | [Духове](design-ghosts.md), [Обсада](design-siege.md), [Числа](design-numbers.md), [Формат на лабиринт](design-maze-format.md) |
| Програмист | [Архитектура](dev-architecture.md) | [Папки](dev-folders.md), [Поток на данни](dev-data-flow.md), [Мрежа](dev-network.md), [Съобщения](api-messages.md) |
| Поддръжка / пускане | [Локално пускане](ops-local.md) | [Тестове](ops-tests.md), [Внедряване](ops-deploy.md), [Проблеми](ops-troubleshooting.md) |

## Карта на уикито
- **Мениджъри:** [Обзор](mgr-overview.md) · [Състояние](mgr-status.md) · [Пътна карта](mgr-roadmap.md) · [Рискове](mgr-risks.md) · [Речник](glossary.md)
- **Дизайнери:** [Правила](design-rules.md) · [Духове](design-ghosts.md) · [Обсада и знамена](design-siege.md) · [Карта на света и портали](design-world-map.md) · [Икономика, мисии, артефакти](design-economy.md) · [Формат на лабиринт](design-maze-format.md) · [Числа](design-numbers.md) · [Админ страница](design-admin.md) · [Текстове и езици](design-texts.md) · [Визуална посока](design-visual.md) · [Дизайн срещу код](design-gdd-vs-code.md)
- **Програмисти:** [Архитектура](dev-architecture.md) · [Папки](dev-folders.md) · [Поток на данни](dev-data-flow.md) · [Мрежов модел](dev-network.md) · [Машини на състоянията](dev-state-machines.md) · [Модел на данните](dev-data-model.md) · [Съхранение](dev-storage.md) · [Идентичност и вход](dev-identity.md) · [Добавки (plugins)](dev-plugins.md)
- **API:** [Мрежови съобщения](api-messages.md) · [HTTP адреси](api-http.md) · [Модули](api-modules.md) · [Формати на настройките](api-config-formats.md)
- **Работа:** [Локално пускане](ops-local.md) · [Тестове](ops-tests.md) · [Внедряване](ops-deploy.md) · [Стил и принос](ops-style.md) · [Проблеми](ops-troubleshooting.md)

## Правила на това уики
- Всяко твърдение има препратка `път/файл:ред`. Редовете са към 2026-12-06 и могат да се изместят.
- „неясно“ означава: не успях да го потвърдя в кода; до него пише къде съм търсил.
- Старата версия (`pacman-scroll-maze`) не е описана тук, освен в кратката история в [Обзор](mgr-overview.md).

---
Следваща: [Обзор на продукта →](mgr-overview.md)
