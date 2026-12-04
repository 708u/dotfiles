{
  description = "Empty stub replaced by a private flake via --override-input";

  outputs = _: {
    darwinModules.default = { };
  };
}
