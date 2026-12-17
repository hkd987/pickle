# Project files: reference

## Problems

`pickle check` and `pickle build` report these before they read the shape or the feature files.
Each is an error, and stops the build.

| code          | what it means, and what to do                                                         |
| ------------- | ------------------------------------------------------------------------------------- |
| `no-config`   | there is no pickle.json in the folder; run pickle in the project's folder, or pass `--dir` |
| `bad-config`  | pickle.json is not valid JSON, or a setting in it is wrong; the message names the setting |
| `no-shape`    | the shape file pickle.json names is missing                                           |
| `bad-shape`   | the shape file is not valid YAML                                                      |
| `no-features` | no feature file matches the `features` patterns in pickle.json                        |
| `no-adapter`  | pickle.json binds a port with the project's own adapter, but `adapters/<port>.ts` is missing |
| `no-profile`  | a service's profile cannot be found: no built-in profile has its name, or its folder holds no TypeScript files; use `builtin:bun-service` |
