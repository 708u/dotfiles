{ ... }:
{
  programs.mise = {
    enable = true;
    globalConfig = {
      tools = {
        node = "26";
        terraform = "latest";
        dart = "3.12.2";
      };
    };
  };
}
